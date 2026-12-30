# Music API

Standalone OpenAPI spec lives at [`docs/openapi.yaml`](./openapi.yaml). General backend conventions and other endpoints are in [`docs/api.md`](./api.md).

## Environment Variables
| Variable | Default | Notes |
| --- | --- | --- |
| `SPOTIFY_CLIENT_ID` | *(empty)* | Spotify Developer Dashboard client ID |
| `SPOTIFY_CLIENT_SECRET` | *(empty)* | Spotify Developer Dashboard client secret |
| `SPOTIFY_REDIRECT_URI` | `http://127.0.0.1:8080/music/callback` | Must match Spotify Dashboard exactly |
| `SPOTIFY_SCOPES` | `user-read-recently-played user-read-currently-playing` | Space-separated OAuth scopes |
| `MUSIC_LOGIN_SECRET` | *(empty)* | Required for `GET /music/login` via `X-Admin-Secret`; unset fails closed (`403`) |

## Endpoints

### Auth
- **`GET /music/login`** *(rate-limited: 5 req/min per client IP)*
  - With header `X-Admin-Secret: <MUSIC_LOGIN_SECRET>`: validates constant-time and redirects (`302`) to Spotify.
  - Without `X-Admin-Secret` and with `Accept: text/html`: serves a minimal password form (`Cache-Control: no-store`) that submits `POST /music/login` so the browser receives the state cookie directly.
  - Otherwise: returns `403` JSON (`{"error":"forbidden"}`).
  - Returns `503` JSON if Spotify OAuth credentials aren't configured.
- **`POST /music/login`** *(rate-limited: 5 req/min per client IP)*
  - Accepts `application/x-www-form-urlencoded` body `secret=<MUSIC_LOGIN_SECRET>` (or `X-Admin-Secret` header), capped at 4096 bytes.
  - Sets single-use `HttpOnly`, `SameSite=Lax` cookie `spotify_oauth_state` (`Secure` automatically when `SPOTIFY_REDIRECT_URI` uses `https://`) and redirects (`303 See Other`) to Spotify.
- **`GET /music/callback?code=...&state=...`**
  - Clears `spotify_oauth_state`, validates `state` with constant-time comparison, exchanges `code` for tokens, and stores `refresh_token` server-side in SQLite (`spotify_auth` row `id = 1`).
  - Returns `200 spotify authorized`, `400` JSON on invalid state / denied / missing code, `502` JSON on token exchange error, or `503` JSON if auth isn't configured.
  - Request logs redact `code`, `state`, `secret`, and `token` query parameters.

### Now Playing (SSE)
- **`GET /music/now-playing`**
  - Mounted outside `middleware.Timeout` and clears the per-request write deadline.
  - Streams `text/event-stream`:
    ```
    event: now-playing
    data: {"is_playing":true,"track_id":"...","name":"...","artist_name":"...","album_name":"...","image_url":"...","spotify_url":"...","preview_url":"...","progress_ms":12000,"duration_ms":200000}
    ```
  - When idle or unauthorized: `{"is_playing":false}`.
  - Sends `: keepalive` every 25s.
  - A single shared broadcaster polls Spotify every 10s **only while at least one client is connected**, and pushes updates when the payload changes.
  - On a track change, metadata is pushed immediately. If the track has a fresh cached `preview_url` in SQLite it is included right away; otherwise Deezer is queried asynchronously (using the track's ISRC first), persisted to SQLite if the track already exists, and broadcast in a follow-up `now-playing` event. In-flight lookups are canceled if the song skips or the last SSE client disconnects.

### Cached Library & Previews
- **`GET /music/recent?limit=24`** (`limit` clamped `1..100`)
  - Returns recently played tracks from SQLite: `[{ played_at, track_id, name, artist_name, spotify_url, image_url }]`.
- **`GET /music/albums?limit=20`** (`limit` clamped `1..100`)
  - Returns recent albums: `[{ album_id, name, artist_name, spotify_url, image_url, preview_track_id, last_played_at }]`.
- **`GET /music/artists?limit=20`** (`limit` clamped `1..100`)
  - Returns recent artists: `[{ artist_id, name, spotify_url, image_url, preview_track_id, last_played_at }]`.
- **`GET /music/tracks/{trackID}/preview`**
  - Returns `{ track_id, preview_url, expires_at }`.
  - Serves cached SQLite value when `preview_url` is set and `expires_at > now`. Otherwise fetches from Deezer (ISRC lookup, fallback to artist+title search) and caches using Deezer's signed `hdnea=exp` timestamp minus a 60s buffer (15m fallback if unsigned, 24h retry TTL when missing).
  - Returns `404` if `trackID` is not in SQLite, `502` on Deezer error, `503` if preview provider is nil.

## Background Sync
- **Spotify recently played + missing artist images:** runs on startup and every **2 minutes**, then wakes the preview worker (non-blocking) to backfill only unfetched tracks (`expires_at = 0`). Both background sync and `now-playing` polling respect Spotify HTTP `429` `Retry-After` backoff (defaulting to `30s` if missing/invalid).
- **Deezer preview URL worker:** runs in parallel on startup and every **7 days** (weekly) to drain tracks where `expires_at <= now` in batches of 100 (using Deezer's signed `hdnea=exp` minus 60s when found, 15m fallback if unsigned, and 24h retry when missing). Stops early if a batch makes zero progress during a Deezer outage. On-demand `/music/tracks/{trackID}/preview` and `now-playing` always refresh expired signed URLs immediately.

## Example: Trigger OAuth login
Open `http://127.0.0.1:8080/music/login` in a browser and submit your `MUSIC_LOGIN_SECRET` in the form (sets the `spotify_oauth_state` cookie directly in the browser and redirects `303` to Spotify).

For API-only inspection:
```sh
curl -i -H "X-Admin-Secret: $MUSIC_LOGIN_SECRET" http://127.0.0.1:8080/music/login
```
