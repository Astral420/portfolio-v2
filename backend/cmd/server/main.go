package main

import (
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/Astral420/portfolio-v2/internal/config"
	"github.com/Astral420/portfolio-v2/internal/messageboard"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

func main() {
	logger := slog.New(slog.NewTextHandler(os.Stdout, nil))
	cfg := config.DefaultConfig()

	var db *sql.DB

	srv := &Server{
		cfg:    cfg,
		db:     db,
		logger: logger,
	}

	httpServer := &http.Server{
		Addr:         cfg.Addr,
		Handler:      srv.routes(),
		ReadTimeout:  cfg.ReadTimeout,
		WriteTimeout: cfg.WriteTimeout,
		IdleTimeout:  cfg.IdleTimeout,
	}

	logger.Info("HTTP Server Started on port", "addr", cfg.Addr)

	err := httpServer.ListenAndServe()

	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		logger.Error("server failed", "err", err)
		os.Exit(1)
	}
}

func (s *Server) routes() http.Handler {
	messageHandler := messageboard.NewHandler(s.db)

	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	r.Use(middleware.ClientIPFromRemoteAddr)
	r.Use(middleware.Logger)
	r.Use(middleware.Recoverer)

	r.Use(middleware.Timeout(60 * time.Second))

	r.Get("/health", s.healthCheck)

	r.Route("/messages", messageHandler.MessageRouter)

	return r
}

func (s *Server) healthCheck(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("ok"))
}

type Server struct {
	cfg    config.Config
	db     *sql.DB
	logger *slog.Logger
}
