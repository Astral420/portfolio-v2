package tests

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	"github.com/Astral420/portfolio-v2/internal/database"
	_ "modernc.org/sqlite"
)

func TestBaselineDatabasePreservesDataAcrossReopen(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "persist.db")

	db, err := database.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("first Open failed: %v", err)
	}
	q := database.New(db)
	msg, err := q.CreateMessage(ctx, database.CreateMessageParams{
		MessageBody: "persisted hello",
	})
	if err != nil {
		_ = db.Close()
		t.Fatalf("CreateMessage failed: %v", err)
	}
	if err := q.SaveAuth(ctx, database.SaveAuthParams{
		RefreshToken: "rt-persisted",
		AuthorizedAt: 1700001234,
	}); err != nil {
		_ = db.Close()
		t.Fatalf("SaveAuth failed: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("first Close failed: %v", err)
	}

	db2, err := database.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("second Open failed: %v", err)
	}
	defer db2.Close()

	q2 := database.New(db2)
	messages, err := q2.ListMessages(ctx, 10)
	if err != nil {
		t.Fatalf("ListMessages failed: %v", err)
	}
	if len(messages) != 1 || messages[0].MessageID != msg.MessageID || messages[0].MessageBody != "persisted hello" {
		t.Fatalf("messages after reopen = %+v, want single persisted row", messages)
	}

	auth, err := q2.GetAuth(ctx)
	if err != nil {
		t.Fatalf("GetAuth failed: %v", err)
	}
	if auth.RefreshToken != "rt-persisted" || auth.AuthorizedAt != 1700001234 {
		t.Fatalf("auth after reopen = %+v, want rt-persisted / 1700001234", auth)
	}
}

func TestSecurityM5VersionedSchemaMigrations(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "migrated.db")
	db, err := database.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}

	var version int
	if err := db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		_ = db.Close()
		t.Fatalf("query user_version: %v", err)
	}
	if version != 2 {
		_ = db.Close()
		t.Fatalf("PRAGMA user_version = %d, want 2 (versioned migrations)", version)
	}

	var idxName string
	if err := db.QueryRowContext(ctx, "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_messages_visible'").Scan(&idxName); err != nil {
		_ = db.Close()
		t.Fatalf("expected idx_messages_visible to exist: %v", err)
	}
	if err := db.Close(); err != nil {
		t.Fatalf("Close failed: %v", err)
	}

	// Verify user_version persists across reopen.
	db2, err := database.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("reopen failed: %v", err)
	}
	defer db2.Close()

	if err := db2.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		t.Fatalf("query user_version after reopen: %v", err)
	}
	if version != 2 {
		t.Fatalf("PRAGMA user_version after reopen = %d, want 2", version)
	}
}

func TestSecurityM5LegacyUpgradePreservesDataAndAddsHidden(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "legacy.db")

	raw, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("raw sql.Open failed: %v", err)
	}
	legacySchema := `
CREATE TABLE artists (
    artist_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    image_url TEXT,
    spotify_url TEXT NOT NULL
);
CREATE TABLE albums (
    album_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    image_url TEXT,
    spotify_url TEXT
);
CREATE TABLE tracks (
    track_id TEXT PRIMARY KEY,
    album_id TEXT REFERENCES albums(album_id),
    artist_id TEXT REFERENCES artists(artist_id),
    name TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    spotify_url TEXT NOT NULL,
    isrc TEXT,
    preview_url TEXT,
    expires_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE plays (
    played_at INTEGER PRIMARY KEY,
    track_id  TEXT NOT NULL REFERENCES tracks(track_id)
);
CREATE TABLE messages (
    message_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT CHECK (length(name) <= 30),
    message_body TEXT NOT NULL CHECK (length(message_body) <= 255),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE spotify_auth (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    refresh_token TEXT NOT NULL,
    authorized_at INTEGER NOT NULL
);
CREATE INDEX idx_plays_track_played ON plays(track_id, played_at DESC);
CREATE INDEX idx_tracks_expires_at ON tracks(expires_at);
CREATE INDEX idx_artists_missing_image ON artists(artist_id) WHERE image_url IS NULL;
INSERT INTO artists (artist_id, name, spotify_url) VALUES ('ar1', 'Artist One', 'https://open.spotify.com/artist/ar1');
INSERT INTO albums (album_id, name, artist_name) VALUES ('al1', 'Album One', 'Artist One');
INSERT INTO tracks (track_id, album_id, artist_id, name, artist_name, spotify_url) VALUES ('tr1', 'al1', 'ar1', 'Track One', 'Artist One', 'https://open.spotify.com/track/tr1');
INSERT INTO messages (name, message_body) VALUES ('Alice', 'first legacy message');
INSERT INTO messages (name, message_body) VALUES ('Bob', 'second legacy message');
INSERT INTO spotify_auth (id, refresh_token, authorized_at) VALUES (1, 'rt-legacy', 1700009999);
`
	if _, err := raw.ExecContext(ctx, legacySchema); err != nil {
		_ = raw.Close()
		t.Fatalf("seed legacy db failed: %v", err)
	}
	var initialVersion int
	if err := raw.QueryRowContext(ctx, "PRAGMA user_version").Scan(&initialVersion); err != nil {
		_ = raw.Close()
		t.Fatalf("query initial user_version: %v", err)
	}
	if initialVersion != 0 {
		_ = raw.Close()
		t.Fatalf("initial user_version = %d, want 0", initialVersion)
	}
	if err := raw.Close(); err != nil {
		t.Fatalf("close raw db failed: %v", err)
	}

	db, err := database.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("database.Open on legacy db failed: %v", err)
	}
	defer db.Close()

	var version int
	if err := db.QueryRowContext(ctx, "PRAGMA user_version").Scan(&version); err != nil {
		t.Fatalf("query upgraded user_version: %v", err)
	}
	if version != 2 {
		t.Fatalf("upgraded PRAGMA user_version = %d, want 2", version)
	}

	q := database.New(db)

	track, err := q.GetTrack(ctx, "tr1")
	if err != nil {
		t.Fatalf("GetTrack failed: %v", err)
	}
	if track.Name != "Track One" || track.ArtistName != "Artist One" {
		t.Fatalf("track = %+v, want Track One / Artist One", track)
	}

	auth, err := q.GetAuth(ctx)
	if err != nil {
		t.Fatalf("GetAuth failed: %v", err)
	}
	if auth.RefreshToken != "rt-legacy" || auth.AuthorizedAt != 1700009999 {
		t.Fatalf("auth = %+v, want rt-legacy / 1700009999", auth)
	}

	msgs, err := q.ListMessages(ctx, 10)
	if err != nil {
		t.Fatalf("ListMessages failed: %v", err)
	}
	if len(msgs) != 2 {
		t.Fatalf("len(msgs) = %d, want 2 (%+v)", len(msgs), msgs)
	}
	if msgs[0].MessageBody != "second legacy message" || msgs[1].MessageBody != "first legacy message" {
		t.Fatalf("msgs = %+v, unexpected order or content", msgs)
	}
	if msgs[0].Hidden != 0 || msgs[1].Hidden != 0 {
		t.Fatalf("msgs hidden flags = %d, %d; want 0, 0", msgs[0].Hidden, msgs[1].Hidden)
	}

	hiddenID := msgs[0].MessageID
	affected, err := q.HideMessage(ctx, hiddenID)
	if err != nil {
		t.Fatalf("HideMessage failed: %v", err)
	}
	if affected != 1 {
		t.Fatalf("first HideMessage affected = %d, want 1", affected)
	}

	affected, err = q.HideMessage(ctx, hiddenID)
	if err != nil {
		t.Fatalf("second HideMessage failed: %v", err)
	}
	if affected != 0 {
		t.Fatalf("second HideMessage affected = %d, want 0", affected)
	}

	visible, err := q.ListMessages(ctx, 10)
	if err != nil {
		t.Fatalf("ListMessages after hide failed: %v", err)
	}
	if len(visible) != 1 || visible[0].MessageID != msgs[1].MessageID {
		t.Fatalf("visible messages after hide = %+v, want only message %d", visible, msgs[1].MessageID)
	}

	before, err := q.ListMessagesBefore(ctx, database.ListMessagesBeforeParams{
		MessageID: hiddenID + 10,
		Limit:     10,
	})
	if err != nil {
		t.Fatalf("ListMessagesBefore after hide failed: %v", err)
	}
	if len(before) != 1 || before[0].MessageID != msgs[1].MessageID {
		t.Fatalf("ListMessagesBefore after hide = %+v, want only message %d", before, msgs[1].MessageID)
	}
}

func TestSecurityL2DatabaseDirectoryAndFilePermissions(t *testing.T) {
	ctx := context.Background()
	dir := filepath.Join(t.TempDir(), "securedata")
	dbPath := filepath.Join(dir, "portfolio.db")

	db, err := database.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("Open failed: %v", err)
	}
	defer db.Close()

	dirInfo, err := os.Stat(dir)
	if err != nil {
		t.Fatalf("stat db dir: %v", err)
	}
	if perm := dirInfo.Mode().Perm(); perm&0o077 != 0 {
		t.Errorf("db directory permissions = %04o, want no group/other access (e.g. 0700)", perm)
	}

	fileInfo, err := os.Stat(dbPath)
	if err != nil {
		t.Fatalf("stat db file: %v", err)
	}
	if perm := fileInfo.Mode().Perm(); perm&0o077 != 0 {
		t.Errorf("db file permissions = %04o, want no group/other access (e.g. 0600)", perm)
	}

	for _, suffix := range []string{"-wal", "-shm"} {
		info, err := os.Stat(dbPath + suffix)
		if err != nil {
			if os.IsNotExist(err) {
				continue
			}
			t.Fatalf("stat %s: %v", dbPath+suffix, err)
		}
		if perm := info.Mode().Perm(); perm&0o077 != 0 {
			t.Errorf("db sidecar %s permissions = %04o, want no group/other access (e.g. 0600)", suffix, perm)
		}
	}
}
