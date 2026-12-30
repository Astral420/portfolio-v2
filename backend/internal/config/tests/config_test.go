package tests

import (
	"strings"
	"testing"

	"github.com/Astral420/portfolio-v2/internal/config"
)

func TestLoadTrimsSpotifyCredentials(t *testing.T) {
	t.Setenv("SPOTIFY_CLIENT_ID", "  client-id  \n")
	t.Setenv("SPOTIFY_CLIENT_SECRET", "\tclient-secret  ")

	cfg := config.Load()
	if cfg.SpotifyClientID != "client-id" {
		t.Fatalf("SpotifyClientID = %q, want %q", cfg.SpotifyClientID, "client-id")
	}
	if cfg.SpotifyClientSecret != "client-secret" {
		t.Fatalf("SpotifyClientSecret = %q, want %q", cfg.SpotifyClientSecret, "client-secret")
	}
}

func TestLoadParsesSecurityAndModerationEnvVars(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("BFF_SHARED_SECRET", "  bff-secret-0123456789abcdef012345  ")
	t.Setenv("TRUST_LOOPBACK_REAL_IP", "true")
	t.Setenv("MESSAGES_DISABLED", "true")
	t.Setenv("CENSORED_WORDS_PATH", "  /etc/portfolio/words.txt  ")

	cfg := config.Load()
	if cfg.AppEnv != "production" {
		t.Fatalf("AppEnv = %q, want production", cfg.AppEnv)
	}
	if cfg.BFFSharedSecret != "bff-secret-0123456789abcdef012345" {
		t.Fatalf("unexpected BFFSharedSecret: %q", cfg.BFFSharedSecret)
	}
	if !cfg.TrustLoopbackRealIP {
		t.Fatalf("TrustLoopbackRealIP = false, want true")
	}
	if !cfg.MessagesDisabled {
		t.Fatalf("MessagesDisabled = false, want true")
	}
	if cfg.CensoredWordsPath != "/etc/portfolio/words.txt" {
		t.Fatalf("CensoredWordsPath = %q, want /etc/portfolio/words.txt", cfg.CensoredWordsPath)
	}
}

func TestValidateProductionConfig(t *testing.T) {
	devCfg := config.DefaultConfig()
	if err := devCfg.Validate(); err != nil {
		t.Fatalf("development config should pass Validate: %v", err)
	}

	validProd := config.DefaultConfig()
	validProd.AppEnv = "production"
	validProd.MusicLoginSecret = strings.Repeat("a", 32)
	validProd.BFFSharedSecret = strings.Repeat("b", 32)
	validProd.SpotifyClientID = "cid"
	validProd.SpotifyClientSecret = "csec"
	validProd.SpotifyRedirectURI = "https://api.example.com/music/callback"
	validProd.CORSAllowedOrigins = []string{"https://example.com"}
	if err := validProd.Validate(); err != nil {
		t.Fatalf("valid production config failed Validate: %v", err)
	}

	badProd := config.DefaultConfig()
	badProd.AppEnv = "production"
	badProd.MusicLoginSecret = "short"
	badProd.BFFSharedSecret = "short"
	badProd.SpotifyClientID = "cid"
	badProd.SpotifyRedirectURI = "http://127.0.0.1:8080/music/callback"
	badProd.CORSAllowedOrigins = []string{"*", "http://localhost:3000"}
	err := badProd.Validate()
	if err == nil {
		t.Fatalf("expected error for insecure production config")
	}
	for _, want := range []string{"MUSIC_LOGIN_SECRET", "BFF_SHARED_SECRET", "SPOTIFY_REDIRECT_URI", "CORS_ALLOWED_ORIGINS"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("Validate error missing %q: %v", want, err)
		}
	}
}
