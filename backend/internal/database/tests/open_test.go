package tests

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/Astral420/portfolio-v2/internal/database"
)

func TestOpenAppliesPragmasAndSchema(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "test.db")

	db, err := database.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer db.Close()

	var journalMode string
	if err := db.QueryRowContext(ctx, "PRAGMA journal_mode").Scan(&journalMode); err != nil {
		t.Fatalf("query journal_mode: %v", err)
	}
	if strings.ToLower(journalMode) != "wal" {
		t.Errorf("journal_mode = %q, want wal", journalMode)
	}

	var foreignKeys int
	if err := db.QueryRowContext(ctx, "PRAGMA foreign_keys").Scan(&foreignKeys); err != nil {
		t.Fatalf("query foreign_keys: %v", err)
	}
	if foreignKeys != 1 {
		t.Errorf("foreign_keys = %d, want 1", foreignKeys)
	}

	var busyTimeout int
	if err := db.QueryRowContext(ctx, "PRAGMA busy_timeout").Scan(&busyTimeout); err != nil {
		t.Fatalf("query busy_timeout: %v", err)
	}
	if busyTimeout != 5000 {
		t.Errorf("busy_timeout = %d, want 5000", busyTimeout)
	}

	q := database.New(db)
	if err := q.SaveAuth(ctx, database.SaveAuthParams{
		RefreshToken: "rt-123",
		AuthorizedAt: 1700000000,
	}); err != nil {
		t.Fatalf("SaveAuth failed: %v", err)
	}

	got, err := q.GetAuth(ctx)
	if err != nil {
		t.Fatalf("GetAuth failed: %v", err)
	}
	if got.RefreshToken != "rt-123" || got.AuthorizedAt != 1700000000 {
		t.Errorf("GetAuth = %+v, want rt-123 / 1700000000", got)
	}

	for _, idx := range []string{"idx_plays_track_played", "idx_tracks_expires_at", "idx_artists_missing_image"} {
		var name string
		err := db.QueryRowContext(ctx, "SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?", idx).Scan(&name)
		if err != nil {
			t.Errorf("expected index %q to exist: %v", idx, err)
		}
	}
}
