package main

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Astral420/portfolio-v2/internal/config"
	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/github"
	"github.com/Astral420/portfolio-v2/internal/httpx"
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
	if err := cfg.Validate(); err != nil {
		logger.Error("invalid configuration", "err", err)
		os.Exit(1)
	}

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
	sharedTransport := http.DefaultTransport.(*http.Transport).Clone()
	newHTTPClient := func(timeout time.Duration) *http.Client {
		return &http.Client{Transport: sharedTransport, Timeout: timeout}
	}

	spotifyAuth := spotify.NewAuth(
		spotify.AuthConfig{
			ClientID:     cfg.SpotifyClientID,
			ClientSecret: cfg.SpotifyClientSecret,
			RedirectURI:  cfg.SpotifyRedirectURI,
			Scopes:       cfg.SpotifyScopes,
			HTTPClient:   newHTTPClient(10 * time.Second),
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
		logger.Warn("MUSIC_LOGIN_SECRET not set; admin endpoints will return 403")
	} else if len(cfg.MusicLoginSecret) < config.MinProductionSecretLength {
		logger.Warn("MUSIC_LOGIN_SECRET is shorter than recommended minimum", "min_length", config.MinProductionSecretLength)
	}
	if cfg.BFFSharedSecret == "" {
		logger.Warn("BFF_SHARED_SECRET not set; forwarded X-Client-IP headers will be ignored")
	}
	if cfg.MessagesDisabled {
		logger.Info("message board posting disabled via MESSAGES_DISABLED=true")
	}
	if !spotifyAuth.Configured() {
		logger.Warn("spotify oauth credentials not set; /music/login will return 503")
	} else if !spotifyAuth.HasRefreshToken() {
		logger.Info("spotify not yet authorized; open /music/login in a browser or send X-Admin-Secret to connect")
	}

	spotifyClient := spotify.NewClient(spotifyAuth, newHTTPClient(10*time.Second))
	deezerClient := deezer.NewClient(newHTTPClient(10 * time.Second))
	gitHubClient := github.NewClient(newHTTPClient(15*time.Second), cfg.GitHubToken, cfg.GitHubUsername)

	spotify.StartSync(appCtx, db, queries, spotifyClient, deezerClient, logger)

	messageHandler := messageboard.NewHandler(db)
	messageHandler.SetLogger(logger)
	messageHandler.SetShutdownContext(appCtx)
	messageHandler.SetAdminSecret(cfg.MusicLoginSecret)
	messageHandler.SetPostDisabled(cfg.MessagesDisabled)
	if cfg.CensoredWordsPath != "" {
		censor, err := messageboard.NewCensorFromFile(cfg.CensoredWordsPath)
		if err != nil {
			logger.Error("failed to load censored words file", "path", cfg.CensoredWordsPath, "err", err)
			os.Exit(1)
		}
		messageHandler.SetCensor(censor)
	}

	musicHandler := spotify.NewHandler(queries, spotifyAuth, spotifyClient, deezerClient, cfg.MusicLoginSecret)
	musicHandler.SetLogger(logger)
	musicHandler.SetShutdownContext(appCtx)

	srv := &Server{
		cfg:            cfg,
		messageHandler: messageHandler,
		musicHandler:   musicHandler,
		gitHubHandler:  github.NewHandler(gitHubClient, logger),
		logger:         logger,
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

	// Wait for background now-playing goroutines to finish before db.Close runs.
	done := make(chan struct{})
	go func() {
		musicHandler.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		logger.Warn("timed out waiting for background music workers to exit")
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
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(httpx.TrustedClientIPMiddlewareWithLoopbackRealIP(s.cfg.BFFSharedSecret, s.cfg.TrustLoopbackRealIP))
	r.Use(s.requestLogger)
	r.Use(middleware.Recoverer)
	r.Use(cors.Handler(cors.Options{
		AllowedOrigins: s.cfg.CORSAllowedOrigins,
		AllowedMethods: []string{"GET", "POST", "OPTIONS"},
		AllowedHeaders: []string{"Accept", "Content-Type"},
		MaxAge:         300,
	}))

	// Long-lived SSE streams mounted outside middleware.Timeout.
	r.Get("/music/now-playing", s.musicHandler.NowPlayingSSE)
	r.Get("/messages/stream", s.messageHandler.StreamMessages)

	r.Group(func(r chi.Router) {
		// Keep handler timeout below http.Server.WriteTimeout so it fires cleanly first.
		r.Use(middleware.Timeout(25 * time.Second))

		r.Get("/health", s.healthCheck)
		r.Route("/messages", s.messageHandler.MessageRouter)
		r.Route("/music", s.musicHandler.MusicRouter)
		r.Route("/contributions", s.gitHubHandler.GitHubRouter)
	})

	return r
}

func (s *Server) requestLogger(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
		next.ServeHTTP(ww, r)

		log := s.logger
		if log == nil {
			log = slog.Default()
		}
		log.Info("http request",
			"request_id", middleware.GetReqID(r.Context()),
			"method", r.Method,
			"path", redactLogPath(r.URL),
			"client_ip", httpx.ClientIP(r),
			"status", ww.Status(),
			"bytes", ww.BytesWritten(),
			"duration", time.Since(start),
		)
	})
}

func redactLogPath(u *url.URL) string {
	if u == nil {
		return ""
	}
	if u.Path == "/music/callback" {
		if u.RawQuery == "" {
			return u.Path
		}
		return u.Path + "?[REDACTED]"
	}
	if u.RawQuery == "" {
		return u.Path
	}
	q := u.Query()
	for _, key := range []string{"code", "state", "secret", "token"} {
		if q.Has(key) {
			q.Set(key, "[REDACTED]")
		}
	}
	return u.Path + "?" + q.Encode()
}

func (s *Server) healthCheck(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("ok"))
}

type Server struct {
	cfg            config.Config
	messageHandler *messageboard.Handler
	musicHandler   *spotify.Handler
	gitHubHandler  *github.Handler
	logger         *slog.Logger
}
