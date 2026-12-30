-- name: UpsertArtist :exec
INSERT INTO artists (artist_id, name, spotify_url)
VALUES (?, ?, ?)
ON CONFLICT (artist_id) DO UPDATE SET
    name = excluded.name,
    spotify_url = excluded.spotify_url;

-- name: ListArtistsMissingImage :many
SELECT artist_id FROM artists WHERE image_url IS NULL LIMIT ?;

-- name: SetArtistImage :exec
UPDATE artists SET image_url = ? WHERE artist_id = ?;

-- name: UpsertAlbum :exec
INSERT INTO albums (album_id, name, artist_name, image_url, spotify_url)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT (album_id) DO UPDATE SET
    name = excluded.name,
    artist_name = excluded.artist_name,
    image_url = excluded.image_url,
    spotify_url = excluded.spotify_url;

-- name: UpsertTrack :exec
INSERT INTO tracks (track_id, album_id, artist_id, name, artist_name, spotify_url, isrc)
VALUES (?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (track_id) DO UPDATE SET
    name = excluded.name,
    artist_name = excluded.artist_name,
    isrc = COALESCE(excluded.isrc, tracks.isrc);

-- name: InsertPlay :exec
INSERT INTO plays (played_at, track_id) VALUES (?, ?)
ON CONFLICT (played_at) DO NOTHING;

-- name: ListRecentlyPlayed :many
SELECT CAST(MAX(p.played_at) AS INTEGER) AS played_at, t.track_id, t.name, t.artist_name, t.spotify_url, a.image_url
FROM plays p
JOIN tracks t ON t.track_id = p.track_id
JOIN albums a ON a.album_id = t.album_id
GROUP BY t.track_id
ORDER BY played_at DESC
LIMIT ?;

-- name: ListRecentAlbums :many
-- Note: SQLite guarantees bare columns (e.g. t.track_id) come from a row matching MAX(p.played_at).
SELECT a.album_id, a.name, a.artist_name, a.spotify_url, a.image_url,
       t.track_id AS preview_track_id,
       CAST(MAX(p.played_at) AS INTEGER) AS last_played_at
FROM plays p
JOIN tracks t ON t.track_id = p.track_id
JOIN albums a ON a.album_id = t.album_id
GROUP BY a.album_id
ORDER BY last_played_at DESC
LIMIT ?;

-- name: ListRecentArtists :many
-- Note: SQLite guarantees bare columns (e.g. t.track_id) come from a row matching MAX(p.played_at).
SELECT ar.artist_id, ar.name, ar.spotify_url, ar.image_url,
       t.track_id AS preview_track_id,
       CAST(MAX(p.played_at) AS INTEGER) AS last_played_at
FROM plays p
JOIN tracks t ON t.track_id = p.track_id
JOIN artists ar ON ar.artist_id = t.artist_id
GROUP BY ar.artist_id
ORDER BY last_played_at DESC
LIMIT ?;

-- name: GetTrack :one
SELECT * FROM tracks WHERE track_id = ?;

-- name: ListTracksDueForPreview :many
SELECT track_id, name, artist_name, isrc
FROM tracks
WHERE expires_at <= ?
ORDER BY expires_at ASC, track_id ASC
LIMIT ? OFFSET ?;

-- name: SetPreview :exec
UPDATE tracks SET preview_url = ?, expires_at = ? WHERE track_id = ?;

-- name: CreateMessage :one
INSERT INTO messages (name, message_body) VALUES (?, ?)
RETURNING *;

-- name: ListMessages :many
SELECT * FROM messages WHERE hidden = 0 ORDER BY message_id DESC LIMIT ?;

-- name: ListMessagesBefore :many
SELECT * FROM messages WHERE hidden = 0 AND message_id < ? ORDER BY message_id DESC LIMIT ?;

-- name: HideMessage :execrows
UPDATE messages SET hidden = 1 WHERE message_id = ? AND hidden = 0;

-- name: GetAuth :one
SELECT * FROM spotify_auth WHERE id = 1;

-- name: SaveAuth :exec
INSERT INTO spotify_auth (id, refresh_token, authorized_at)
VALUES (1, ?, ?)
ON CONFLICT (id) DO UPDATE SET
    refresh_token = excluded.refresh_token,
    authorized_at = excluded.authorized_at;