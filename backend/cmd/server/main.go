package main

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/Astral420/portfolio-v2/internal/config"
	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/messageboard"
	"github.com/Astral420/portfolio-v2/internal/music/spotify"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/joho/godotenv"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, nil))

	if err := godotenv.Load(); err != nil && !errors.Is(err, os.ErrNotExist) {
		logger.Warn("failed to load .env file", "err", err)
	}

	cfg := config.Load()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	db, err := database.Open(ctx, cfg.DBPath)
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

	if !spotifyAuth.Configured() {
		logger.Warn("spotify oauth credentials not set; /music/login will return 503")
	} else if !spotifyAuth.HasRefreshToken() {
		logger.Info("spotify not yet authorized; visit /music/login to connect")
	}

	srv := &Server{
		cfg:         cfg,
		db:          db,
		spotifyAuth: spotifyAuth,
		logger:      logger,
	}

	httpServer := &http.Server{
		Addr:         cfg.Addr,
		Handler:      srv.routes(),
		ReadTimeout:  cfg.ReadTimeout,
		WriteTimeout: cfg.WriteTimeout,
		IdleTimeout:  cfg.IdleTimeout,
	}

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
	musicHandler := spotify.NewHandler(s.db, s.spotifyAuth)

	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(middleware.ClientIPFromRemoteAddr)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)

	r.Use(middleware.Timeout(60 * time.Second))

	r.Get("/health", s.healthCheck)

	r.Route("/messages", messageHandler.MessageRouter)
	r.Route("/music", musicHandler.MusicRouter)

	return r
}

func (s *Server) healthCheck(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("ok"))
}

type Server struct {
	cfg         config.Config
	db          *sql.DB
	spotifyAuth *spotify.Auth
	logger      *slog.Logger
}
