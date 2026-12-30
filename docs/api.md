# Backend API

General API contract overview for the Portfolio v2 Go backend. The standalone OpenAPI 3.1 spec lives at [`docs/openapi.yaml`](./openapi.yaml) and can be viewed, validated, or imported directly into Swagger Editor, Postman, Bruno, Redoc, or VS Code OpenAPI extensions with no extra backend dependencies.

## Base URL & Environment
Default local address: `http://127.0.0.1:8080`.

| Variable | Default | Notes |
| --- | --- | --- |
| `ADDR` | `:8080` | HTTP listen address |
| `DATABASE_PATH` | `data/portfolio.db` | SQLite path (WAL mode, versioned `PRAGMA user_version` migrations, `0700`/`0600` perms) |

Feature-specific environment variables are listed in each API doc below.

## General Conventions
- **JSON responses:** Endpoints returning structured data respond with `Content-Type: application/json`.
- **Error format:** All endpoints return JSON errors in the shape `{"error":"<message>"}`.
- **Pagination:** List endpoints accept `?limit=<n>` clamped to `1..100` (see individual docs for defaults and cursors).
- **SSE streams:** Long-lived `text/event-stream` endpoints are mounted outside `middleware.Timeout(25s)`, clear the per-request write deadline, send `X-Accel-Buffering: no`, enforce per-client/global caps and a 15m max lifetime, and emit `: keepalive` comments every `25s`.

## Endpoints Overview

### System
- **`GET /health`** — Returns `200 ok` (`text/plain`).

### APIs
| Domain | Routes | Docs |
| --- | --- | --- |
| **Message Board** | `GET /messages`, `POST /messages`, `DELETE /messages/{id}`, `GET /messages/stream` | [`docs/messageboard-api.md`](./messageboard-api.md) |
| **Music** | `GET /music/login`, `POST /music/login`, `GET /music/callback`, `GET /music/now-playing`, `GET /music/recent`, `GET /music/albums`, `GET /music/artists`, `GET /music/tracks/{trackID}/preview` | [`docs/music-api.md`](./music-api.md) |
| **GitHub** | `GET /contributions` | [`docs/github-api.md`](./github-api.md) |
