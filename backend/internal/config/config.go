package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const MinProductionSecretLength = 32

type Config struct {
	AppEnv              string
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
	BFFSharedSecret     string
	TrustLoopbackRealIP bool
	MessagesDisabled    bool
	CensoredWordsPath   string
	GitHubToken         string
	GitHubUsername      string
	CORSAllowedOrigins  []string
}

func DefaultConfig() Config {
	return Config{
		AppEnv:             "development",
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

	cfg.AppEnv = envOr("APP_ENV", cfg.AppEnv)
	cfg.Addr = envOr("ADDR", cfg.Addr)
	cfg.DBPath = envOr("DATABASE_PATH", cfg.DBPath)
	cfg.SpotifyClientID = strings.TrimSpace(os.Getenv("SPOTIFY_CLIENT_ID"))
	cfg.SpotifyClientSecret = strings.TrimSpace(os.Getenv("SPOTIFY_CLIENT_SECRET"))
	cfg.SpotifyRedirectURI = envOr("SPOTIFY_REDIRECT_URI", cfg.SpotifyRedirectURI)
	cfg.MusicLoginSecret = strings.TrimSpace(os.Getenv("MUSIC_LOGIN_SECRET"))
	cfg.BFFSharedSecret = strings.TrimSpace(os.Getenv("BFF_SHARED_SECRET"))
	cfg.CensoredWordsPath = strings.TrimSpace(os.Getenv("CENSORED_WORDS_PATH"))
	cfg.GitHubToken = strings.TrimSpace(os.Getenv("GITHUB_TOKEN"))
	cfg.GitHubUsername = envOr("GITHUB_USERNAME", cfg.GitHubUsername)

	if raw := strings.TrimSpace(os.Getenv("TRUST_LOOPBACK_REAL_IP")); raw != "" {
		if b, err := strconv.ParseBool(raw); err == nil {
			cfg.TrustLoopbackRealIP = b
		}
	}

	if raw := strings.TrimSpace(os.Getenv("MESSAGES_DISABLED")); raw != "" {
		if b, err := strconv.ParseBool(raw); err == nil {
			cfg.MessagesDisabled = b
		}
	}

	if raw := strings.TrimSpace(os.Getenv("SPOTIFY_SCOPES")); raw != "" {
		cfg.SpotifyScopes = strings.Fields(raw)
	}

	if origins := splitCSV(os.Getenv("CORS_ALLOWED_ORIGINS")); len(origins) > 0 {
		cfg.CORSAllowedOrigins = origins
	}

	return cfg
}

// Validate enforces fail-fast security invariants when APP_ENV=production.
func (c Config) Validate() error {
	if !strings.EqualFold(c.AppEnv, "production") {
		return nil
	}

	var errs []error
	if len(c.MusicLoginSecret) < MinProductionSecretLength {
		errs = append(errs, fmt.Errorf("MUSIC_LOGIN_SECRET must be at least %d characters in production", MinProductionSecretLength))
	}
	if len(c.BFFSharedSecret) < MinProductionSecretLength {
		errs = append(errs, fmt.Errorf("BFF_SHARED_SECRET must be at least %d characters in production", MinProductionSecretLength))
	}
	if (c.SpotifyClientID != "" || c.SpotifyClientSecret != "") && !strings.HasPrefix(c.SpotifyRedirectURI, "https://") {
		errs = append(errs, errors.New("SPOTIFY_REDIRECT_URI must use https:// in production"))
	}
	for _, origin := range c.CORSAllowedOrigins {
		if origin == "*" {
			errs = append(errs, errors.New("CORS_ALLOWED_ORIGINS must not contain '*' in production"))
			continue
		}
		if u, err := url.Parse(origin); err == nil {
			host := strings.ToLower(u.Hostname())
			if host == "localhost" || host == "127.0.0.1" || host == "::1" {
				errs = append(errs, fmt.Errorf("CORS_ALLOWED_ORIGINS must not contain local origin %q in production", origin))
			}
		}
	}
	return errors.Join(errs...)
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
