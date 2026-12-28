package main

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Astral420/portfolio-v2/internal/config"
	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/github"
	"github.com/Astral420/portfolio-v2/internal/messageboard"
	"github.com/Astral420/portfolio-v2/internal/music/deezer"
	"github.com/Astral420/portfolio-v2/internal/music/spotify"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/joho/godotenv"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, nil))

	if err := godotenv.Load(); err != nil && !errors.Is(err, os.ErrNotExist) {
		logger.Warn("failed to load .env file", "err", err)
	}

	cfg := config.Load()

	appCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	initCtx, cancel := context.WithTimeout(appCtx, 10*time.Second)
	db, err := database.Open(initCtx, cfg.DBPath)
	cancel()
	if err != nil {
		logger.Error("database initialization failed", "err", err)
		os.Exit(1)
	}
	defer db.Close()

	queries := database.New(db)

	refreshToken := loadRefreshToken(queries, logger)
	spotifyAuth := spotify.NewAuth(
		spotify.AuthConfig{
			ClientID:     cfg.SpotifyClientID,
			ClientSecret: cfg.SpotifyClientSecret,
			RedirectURI:  cfg.SpotifyRedirectURI,
			Scopes:       cfg.SpotifyScopes,
		},
		refreshToken,
		func(token string) error {
			saveCtx, saveCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer saveCancel()
			return queries.SaveAuth(saveCtx, database.SaveAuthParams{
				RefreshToken: token,
				AuthorizedAt: time.Now().Unix(),
			})
		},
	)

	if cfg.MusicLoginSecret == "" {
		logger.Warn("MUSIC_LOGIN_SECRET not set; /music/login will return 403")
	}
	if !spotifyAuth.Configured() {
		logger.Warn("spotify oauth credentials not set; /music/login will return 503")
	} else if !spotifyAuth.HasRefreshToken() {
		logger.Info("spotify not yet authorized; call /music/login with X-Admin-Secret to connect")
	}

	spotifyClient := spotify.NewClient(spotifyAuth, nil)
	deezerClient := deezer.NewClient(nil)
	gitHubClient := github.NewClient(nil, cfg.GitHubToken, cfg.GitHubUsername)

	spotify.StartSync(appCtx, db, queries, spotifyClient, deezerClient, logger)

	srv := &Server{
		cfg:           cfg,
		db:            db,
		queries:       queries,
		spotifyAuth:   spotifyAuth,
		spotifyClient: spotifyClient,
		deezerClient:  deezerClient,
		gitHubClient:  gitHubClient,
		logger:        logger,
	}

	httpServer := &http.Server{
		Addr:         cfg.Addr,
		Handler:      srv.routes(),
		ReadTimeout:  cfg.ReadTimeout,
		WriteTimeout: cfg.WriteTimeout,
		IdleTimeout:  cfg.IdleTimeout,
	}

	go func() {
		<-appCtx.Done()
		shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer shutdownCancel()
		_ = httpServer.Shutdown(shutdownCtx)
	}()

	logger.Info("HTTP Server Started on port", "addr", cfg.Addr)

	err = httpServer.ListenAndServe()
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Error("server failed", "err", err)
		os.Exit(1)
	}
}

func loadRefreshToken(queries *database.Queries, logger *slog.Logger) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	auth, err := queries.GetAuth(ctx)
	if err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			logger.Warn("failed to load spotify refresh token", "err", err)
		}
		return ""
	}
	return auth.RefreshToken
}

func (s *Server) routes() http.Handler {
	messageHandler := messageboard.NewHandler(s.db)
	musicHandler := spotify.NewHandler(s.queries, s.spotifyAuth, s.spotifyClient, s.deezerClient, s.cfg.MusicLoginSecret)
	gitHubHandler := github.NewHandler(s.gitHubClient, s.logger)
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(middleware.ClientIPFromRemoteAddr)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins: s.cfg.CORSAllowedOrigins,
		AllowedMethods: []string{"GET", "POST", "OPTIONS"},
		AllowedHeaders: []string{"Accept", "Content-Type", "X-Admin-Secret"},
		MaxAge:         300,
	}))

	// Long-lived SSE streams mounted outside middleware.Timeout.
	r.Get("/music/now-playing", musicHandler.NowPlayingSSE)
	r.Get("/messages/stream", messageHandler.StreamMessages)

	r.Group(func(r chi.Router) {
		r.Use(middleware.Timeout(60 * time.Second))

		r.Get("/health", s.healthCheck)
		r.Route("/messages", messageHandler.MessageRouter)
		r.Route("/music", musicHandler.MusicRouter)
		r.Route("/contributions", gitHubHandler.GitHubRouter)
	})

	return r
}

func (s *Server) healthCheck(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("ok"))
}

type Server struct {
	cfg           config.Config
	db            *sql.DB
	queries       *database.Queries
	spotifyAuth   *spotify.Auth
	spotifyClient *spotify.Client
	deezerClient  *deezer.Client
	gitHubClient  *github.Client
	logger        *slog.Logger
}
