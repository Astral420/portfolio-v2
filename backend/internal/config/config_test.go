package config

import "testing"

func TestLoadTrimsSpotifyCredentials(t *testing.T) {
	t.Setenv("SPOTIFY_CLIENT_ID", "  client-id  \n")
	t.Setenv("SPOTIFY_CLIENT_SECRET", "\tclient-secret  ")

	cfg := Load()
	if cfg.SpotifyClientID != "client-id" {
		t.Fatalf("SpotifyClientID = %q, want %q", cfg.SpotifyClientID, "client-id")
	}
	if cfg.SpotifyClientSecret != "client-secret" {
		t.Fatalf("SpotifyClientSecret = %q, want %q", cfg.SpotifyClientSecret, "client-secret")
	}
}
