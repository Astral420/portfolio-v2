# Message Board API

Standalone OpenAPI spec lives at [`docs/openapi.yaml`](./openapi.yaml).

## Schema
Stored in SQLite (`messages` table in `backend/internal/database/migrations/schema.sql`):

| Column | Type | Constraints |
| --- | --- | --- |
| `message_id` | `INTEGER` | `PRIMARY KEY AUTOINCREMENT` |
| `name` | `TEXT` | Nullable, `CHECK (length(name) <= 30)` |
| `message_body` | `TEXT` | `NOT NULL`, `CHECK (length(message_body) <= 255)` |
| `created_at` | `TEXT` | `NOT NULL DEFAULT (datetime('now'))` |

> Existing SQLite databases created before `name` became nullable must rebuild the `messages` table because `CREATE TABLE IF NOT EXISTS` does not alter existing tables.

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
- Uses buffered per-subscriber channels (`16` messages) with non-blocking broadcast so slow clients never block writes or other subscribers. Subscribers are removed on disconnect.

## Error Responses
Errors return JSON:
```json
{ "error": "..." }
```
| Status | When |
| --- | --- |
| `400` | Invalid `before` cursor, malformed/unknown/trailing JSON, empty `message_body`, or rune limit exceeded |
| `413` | Request body exceeds `4096` bytes |
| `500` | Database read/write failure |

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
