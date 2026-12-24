CREATE TABLE IF NOT EXISTS artists (
    artist_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    image_url TEXT,
    spotify_url TEXT,

);

CREATE TABLE IF NOT EXISTS albums (
    album_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    image_url TEXT,
    spotify_url TEXT
);

CREATE TABLE IF NOT EXISTS tracks (
    track_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    album_id TEXT REFERENCES albums(album_id),
    artist_id TEXT REFERENCES artists(artist_id),
    isrc TEXT,
    spotify_url TEXT
);

CREATE TABLE IF NOT EXISTS messages (
    message_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) <= 30),
    message_body TEXT NOT NULL CHECK (length(message_body) <= 255),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);