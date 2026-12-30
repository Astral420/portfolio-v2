# Message Board API

Standalone OpenAPI spec lives at [`docs/openapi.yaml`](./openapi.yaml).

## Schema
Stored in SQLite (`messages` table in `backend/internal/database/migrations/`):

| Column | Type | Constraints |
| --- | --- | --- |
| `message_id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` |
| `name` | `TEXT` | Nullable, `CHECK (length(name) <= 30)` |
| `message_body` | `TEXT` | `NOT NULL`, `CHECK (length(message_body) <= 255)` |
| `created_at` | `TEXT` | `NOT NULL DEFAULT (datetime('now'))` |
| `hidden` | `INTEGER` | `NOT NULL DEFAULT 0` (soft-moderation flag; added by migration `002_messages_hidden.sql`) |

> Migrations are tracked via `PRAGMA user_version` and applied transactionally on startup. Existing `user_version = 0` databases upgrade automatically without data loss.

## Endpoints

### `GET /messages`
Returns messages ordered newest first (`ORDER BY message_id DESC`) with cursor pagination by `message_id`.

| Query Param | Default | Notes |
| --- | --- | --- |
| `limit` | `20` | Clamped to `1..100` (non-positive or invalid values fall back to `20`) |
| `before` | *(none)* | Positive integer `message_id` cursor; returns messages with `message_id < before` (`400` if invalid or `< 1`) |

Response (`200 OK`):
```json
{
  "messages": [
    {
      "message_id": 42,
      "name": "Alice",
      "message_body": "Hello world",
      "created_at": "2026-12-29 01:30:00"
    }
  ],
  "next_before": 42
}
```
- The backend fetches `limit + 1` rows to accurately determine whether older messages exist. `next_before` is `null` on the last page.
- `name` is `null` for anonymous messages.

### `POST /messages`
Creates a new message and broadcasts it to connected SSE subscribers.

Request body (`application/json`):
```json
{
  "name": "Alice",
  "message_body": "Hello world"
}
```

Validation & handling:
- Request body is capped at **4096 bytes** (`413 Request Entity Too Large` if exceeded).
- Strict JSON decoding: unknown fields and trailing data return `400 Bad Request`.
- Whitespace is trimmed from both `name` and `message_body`.
- `name` is optional; omitting it, passing `null`, or passing whitespace only stores `NULL`. Max **30 Unicode characters (runes)**.
- `message_body` is required after trimming. Max **255 Unicode characters (runes)**.
- Returns `201 Created` with the created message object (`message_id`, `name`, `message_body`, `created_at`).

### `GET /messages/stream` (SSE)
Long-lived Server-Sent Events stream mounted outside `middleware.Timeout` with the per-request write deadline cleared.

- Immediately flushes `: connected\n\n` on open.
- Sends `: keepalive\n\n` every **25 seconds**.
- On each successful `POST /messages`, emits:
  ```
  event: message
  data: {"message_id":42,"name":"Alice","message_body":"Hello world","created_at":"2026-12-29 01:30:00"}
  ```
- When a message is moderated via `DELETE /messages/{id}`, emits:
  ```
  event: delete
  data: {"message_id":42}
  ```
- Enforces per-client (`4` concurrent) and global (`100` concurrent) SSE caps (`429` with `Retry-After: 5` on per-client cap, `503` on global cap) and a **15-minute** maximum stream lifetime (clients reconnect cleanly).
- Uses buffered per-subscriber channels (`16` messages) with non-blocking broadcast so slow clients never block writes or other subscribers. Subscribers are removed on disconnect.

### `DELETE /messages/{id}` (Admin Moderation)
Soft-hides a message (`hidden = 1`), excluding it from `GET /messages` and broadcasting `event: delete` to connected SSE clients.

- Protected by `X-Admin-Secret: <MUSIC_LOGIN_SECRET>` (constant-time compare; rate-limited at 5 req/min per client IP).
- Returns `204 No Content` on success, `400` on invalid ID, `403` on missing/wrong secret, `404` if not found or already hidden, and `429` when rate-limited.

## Moderation & Abuse Prevention
- **Kill switch:** Set `MESSAGES_DISABLED=true` to make `POST /messages` return `503` JSON while keeping `GET /messages` and SSE open.
- **Unicode hygiene:** Rejects bidi override/isolate/mark controls (`U+202A–U+202E`, `U+2066–U+2069`, `U+200E`, `U+200F`, `U+061C`), control characters, invisible/zero-width-only messages, and excessive combining marks (> 2 consecutive; > 16 body / > 6 name).
- **Reserved names:** Rejects impersonation of `"Roger Dy"` / `"Astral420"` (normalized).
- **Word censoring:** Whole-word, case-insensitive censoring from the embedded `censored_words.txt` (override via `CENSORED_WORDS_PATH`), replacing matched word characters with `*`.

## Error Responses
Errors return JSON:
```json
{ "error": "..." }
```
| Status | When |
| --- | --- |
| `400` | Invalid `before` cursor or ID, malformed/unknown/trailing JSON, empty/invisible body, disallowed Unicode, reserved name, or rune limit exceeded |
| `403` | Missing or invalid `X-Admin-Secret` on `DELETE /messages/{id}` |
| `404` | Message not found or already hidden on `DELETE /messages/{id}` |
| `413` | Request body exceeds `4096` bytes |
| `429` | Per-client POST/admin rate limit or per-client SSE connection limit exceeded |
| `500` | Database read/write failure |
| `503` | Message board kill switch enabled (`MESSAGES_DISABLED=true`) or global SSE pool full |

## Examples
```sh
# List newest 20 messages
curl "http://127.0.0.1:8080/messages?limit=20"

# Load older page using next_before
curl "http://127.0.0.1:8080/messages?limit=20&before=42"

# Post an anonymous message
curl -i -X POST http://127.0.0.1:8080/messages \
  -H "Content-Type: application/json" \
  -d '{"message_body":"  hello from curl  "}'

# Subscribe to live messages
curl -N http://127.0.0.1:8080/messages/stream
```
