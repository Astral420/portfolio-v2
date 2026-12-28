CREATE TABLE IF NOT EXISTS artists (
    artist_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    image_url TEXT,
    spotify_url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS albums (
    album_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    artist_name TEXT NOT NULL,
    image_url TEXT,
    spotify_url TEXT
);

CREATE TABLE IF NOT EXISTS tracks (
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

CREATE TABLE IF NOT EXISTS plays (
    played_at INTEGER PRIMARY KEY,
    track_id  TEXT NOT NULL REFERENCES tracks(track_id)
);

CREATE TABLE IF NOT EXISTS messages (
    message_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) <= 30),
    message_body TEXT NOT NULL CHECK (length(message_body) <= 255),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS spotify_auth (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    refresh_token TEXT NOT NULL,
    authorized_at INTEGER NOT NULL          -- seconds
);

CREATE INDEX IF NOT EXISTS idx_plays_track_played ON plays(track_id, played_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracks_expires_at ON tracks(expires_at);
CREATE INDEX IF NOT EXISTS idx_artists_missing_image ON artists(artist_id) WHERE image_url IS NULL;