package config

import (
	"os"
	"strings"
	"time"
)

type Config struct {
	Addr                string
	ReadTimeout         time.Duration
	WriteTimeout        time.Duration
	IdleTimeout         time.Duration
	DBPath              string
	SpotifyClientID     string
	SpotifyClientSecret string
	SpotifyRedirectURI  string
	SpotifyScopes       []string
	MusicLoginSecret    string
	GitHubToken         string
	GitHubUsername      string
	CORSAllowedOrigins  []string
}

func DefaultConfig() Config {
	return Config{
		Addr:               ":8080",
		ReadTimeout:        5 * time.Second,
		WriteTimeout:       30 * time.Second,
		IdleTimeout:        60 * time.Second,
		DBPath:             "data/portfolio.db",
		SpotifyRedirectURI: "http://127.0.0.1:8080/music/callback",
		SpotifyScopes:      []string{"user-read-recently-played", "user-read-currently-playing"},
		GitHubUsername:     "Astral420",
		CORSAllowedOrigins: []string{"http://localhost:3000"},
	}
}

func Load() Config {
	cfg := DefaultConfig()

	cfg.Addr = envOr("ADDR", cfg.Addr)
	cfg.DBPath = envOr("DATABASE_PATH", cfg.DBPath)
	cfg.SpotifyClientID = strings.TrimSpace(os.Getenv("SPOTIFY_CLIENT_ID"))
	cfg.SpotifyClientSecret = strings.TrimSpace(os.Getenv("SPOTIFY_CLIENT_SECRET"))
	cfg.SpotifyRedirectURI = envOr("SPOTIFY_REDIRECT_URI", cfg.SpotifyRedirectURI)
	cfg.MusicLoginSecret = strings.TrimSpace(os.Getenv("MUSIC_LOGIN_SECRET"))
	cfg.GitHubToken = strings.TrimSpace(os.Getenv("GITHUB_TOKEN"))
	cfg.GitHubUsername = envOr("GITHUB_USERNAME", cfg.GitHubUsername)

	if raw := strings.TrimSpace(os.Getenv("SPOTIFY_SCOPES")); raw != "" {
		cfg.SpotifyScopes = strings.Fields(raw)
	}

	if origins := splitCSV(os.Getenv("CORS_ALLOWED_ORIGINS")); len(origins) > 0 {
		cfg.CORSAllowedOrigins = origins
	}

	return cfg
}

func splitCSV(raw string) []string {
	var out []string
	for part := range strings.SplitSeq(raw, ",") {
		if v := strings.TrimSpace(part); v != "" {
			out = append(out, v)
		}
	}
	return out
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
