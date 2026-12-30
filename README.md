# Portfolio v2

Personal developer portfolio and case study archive built as a full-stack Go + Next.js application. I used this rehaul as a hands-on way to learn Go as a backend-focused developer while improving my frontend taste—pairing real-time streaming, caching, and SQLite persistence with a bento-style UI, dual themes, and restrained motion.

![Portfolio v2 bento home interface](frontend/public/projects/portfolio-v2.jpg)

## Architecture

The browser talks exclusively to same-origin Next.js App Router API routes under `frontend/src/app/api/*`, which act as a thin BFF proxy in front of the Go backend (`:8080`). Long-lived SSE streams are mounted outside the Go handler timeout middleware so JSON endpoints time out cleanly before `http.Server.WriteTimeout`.

```mermaid
flowchart LR
    subgraph Browser["Browser"]
        UI["Bento UI / Pages"]
        ES["EventSource Clients"]
    end

    subgraph Next["Next.js 16 Frontend & BFF"]
        JSONProxy["/api/* JSON Proxy"]
        SSEProxy["/api/* SSE Proxy"]
        SSG["App Router SSG"]
    end

    subgraph Go["Go Backend · Chi (:8080)"]
        Routes["25s JSON Routes\n/messages · /music/* · /contributions"]
        Streams["No-Timeout SSE\n/messages/stream · /music/now-playing"]
        Sync["Background Sync\n2m Spotify · Preview Backfill"]
        DB[("SQLite (WAL)\nsqlc · Single Conn")]
    end

    subgraph Ext["External APIs"]
        GH["GitHub GraphQL"]
        SP["Spotify Web API"]
        DZ["Deezer API"]
    end

    UI --> JSONProxy --> Routes
    ES <--> SSEProxy <--> Streams
    SSG -.-> UI
    Routes --> DB
    Sync --> DB
    Routes --> GH
    Streams --> SP
    Sync --> SP
    Sync --> DZ
    Routes --> DZ
```

## Features

- **Bento home collage:** Compact desktop-first grid linking featured case studies, bio/setup cards with hardware spec popovers, live message board, now-playing card, and GitHub activity chart.
- **Spotify listening stack:** Demand-driven SSE poller for live playback (starts on first subscriber, stops when the last leaves), OAuth2 with `singleflight` token refresh and rotated refresh token persistence, 2-minute play-history sync, 30-second Deezer audio previews (ISRC first, search fallback, signed `hdnea=exp` expiry parsing), and a squarified treemap wall on `/music`.
- **Real-time message board:** Anonymous optional-name guestbook with keyset cursor pagination, strict JSON decoding, rune validation, per-IP fixed-window rate limiting, bounded concurrent SSE streams, and client catch-up on reconnect.
- **GitHub contribution chart:** Proxied GraphQL calendar with a 10-minute in-memory TTL cache, `singleflight` coalescing, stale-snapshot fallback on upstream failure, and delayed loading scatter animation (150ms delay / 400ms minimum visible time) to avoid flicker.
- **Case studies & inline diagrams:** Static-generated case study pages under `/projects/[slug]` with table-of-contents tracking and pure React SVG diagrams driven by CSS custom properties so both light and dark modes stay crisp.
- **Theming & motion:** Dark charcoal/coral-orange and light linen/UNC-blue themes, fluid `clamp()` typography tokens, circular View Transitions theme reveal on desktop, shared singleton hover preview audio with fade curves, and `prefers-reduced-motion` support.

## Repository Structure

```text
portfolio-v2/
├── .github/workflows/
│   └── deploy-backend.yml          # Test & deploy Go ARM64 binary to OCI
├── backend/
│   ├── cmd/server/main.go          # Server wiring, split timeouts, graceful shutdown
│   ├── sqlc.yml                    # sqlc configuration for SQLite
│   ├── .env.example                # Backend environment template
│   └── internal/
│       ├── config/                 # Env loading & defaults
│       ├── database/
│       │   └── migrations/         # Versioned SQLite migrations (PRAGMA user_version)
│       ├── github/                 # GraphQL client, TTL cache, singleflight handler
│       ├── httpx/                  # JSON helpers, RateLimiter, SSEGuard, write deadlines
│       ├── messageboard/           # Cursor-paginated REST, SSE, censor.go, validate.go
│       └── music/
│           ├── deezer/             # ISRC + search preview lookup
│           └── spotify/            # OAuth2, sync worker, demand-driven SSE poller
├── frontend/
│   ├── next.config.ts              # Next.js 16 configuration
│   ├── tests/                      # Node test runner unit tests
│   └── src/
│       ├── app/                    # App Router pages & /api/* BFF proxy routes
│       ├── components/             # Domain-grouped UI (cards, music, projects, layout)
│       └── lib/                    # API clients, server proxies, data, hooks, motion
└── docs/
    ├── api.md                      # Backend API overview
    ├── deployment.md               # Production deployment guide (OCI + Caddy + Vercel)
    ├── openapi.yaml                # OpenAPI 3.1 specification
    ├── messageboard-api.md         # Message board endpoints & SSE contract
    ├── music-api.md                # Music endpoints, OAuth, preview caching
    ├── github-api.md               # Contributions proxy contract
    └── adding-project-diagrams.md  # Guide for theme-aware React SVG diagrams
```

## Getting Started

### Prerequisites

- **Go** (see `backend/go.mod` for the targeted version)
- **Node.js 20+** and **npm**
- Optional: Spotify Developer app credentials and a GitHub personal access token for live integrations (the message board and static pages work without them)

### 1. Run the Go backend

```bash
cd backend
cp .env.example .env
# Edit .env with your Spotify / GitHub credentials if using live integrations
go run ./cmd/server
```

The server listens on `:8080` by default, creates `data/portfolio.db`, applies the embedded SQLite schema on startup, and exposes `GET /health`.

If you modify `internal/database/migrations/schema.sql` or `internal/database/queries/query.sql`, regenerate the Go query layer with:

```bash
cd backend
sqlc generate
```

### 2. Run the Next.js frontend

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:3000`. By default, the Next.js BFF proxies requests to `http://127.0.0.1:8080`.

### 3. Authorize Spotify (optional)

With `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI`, and `MUSIC_LOGIN_SECRET` configured in `backend/.env`, open `http://127.0.0.1:8080/music/login` in a browser and submit your `MUSIC_LOGIN_SECRET` via the password form (`POST /music/login`). That sets the single-use `HttpOnly`/`SameSite=Lax` `spotify_oauth_state` cookie directly in the browser and redirects (`303`) to Spotify so the callback succeeds seamlessly. Programmatic callers can still use `GET /music/login` with the `X-Admin-Secret` header. After authorization, the refresh token is stored in the `spotify_auth` SQLite table and rotated automatically.

## Environment Variables

### Backend (`backend/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `APP_ENV` | `development` | Set to `production` to fail fast on weak secrets, non-HTTPS Spotify redirect URI, or wildcard/local CORS origins |
| `ADDR` | `:8080` | HTTP listen address |
| `DATABASE_PATH` | `data/portfolio.db` | SQLite file path (WAL mode, versioned `PRAGMA user_version` migrations, `0700`/`0600` perms) |
| `BFF_SHARED_SECRET` | — | Shared secret authenticating `X-Client-IP` forwarded by the Next.js BFF (min 32 chars in production) |
| `TRUST_LOOPBACK_REAL_IP` | `false` | Trust `X-Real-IP` from loopback reverse proxies (e.g. Caddy) for direct browser SSE streams |
| `MESSAGES_DISABLED` | `false` | Kill switch that makes `POST /messages` return `503` while keeping reads open |
| `CENSORED_WORDS_PATH` | *(embedded list)* | Optional path to a custom newline-delimited `.txt` profanity/blocklist file |
| `SPOTIFY_CLIENT_ID` | — | Spotify application client ID |
| `SPOTIFY_CLIENT_SECRET` | — | Spotify application client secret |
| `SPOTIFY_REDIRECT_URI` | `http://127.0.0.1:8080/music/callback` | Registered Spotify OAuth callback URL |
| `SPOTIFY_SCOPES` | `user-read-recently-played user-read-currently-playing` | Space-separated OAuth scopes |
| `MUSIC_LOGIN_SECRET` | — | Admin secret for `/music/login` and `DELETE /messages/{id}` (min 32 chars in production) |
| `GITHUB_TOKEN` | — | GitHub token for the GraphQL contributions query |
| `GITHUB_USERNAME` | `Astral420` | GitHub username to fetch contributions for |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:3000` | Comma-separated allowed CORS origins |

### Frontend (`frontend/.env.local`, optional)

| Variable | Default | Description |
| --- | --- | --- |
| `API_BASE_URL` | `http://127.0.0.1:8080` *(dev only)* | Base URL for the Go backend proxy (required when `NODE_ENV=production`) |
| `BFF_SHARED_SECRET` | — | Must match the backend's `BFF_SHARED_SECRET` so forwarded client IPs are trusted |
| `MESSAGES_API_BASE_URL` | `API_BASE_URL` | Optional override for `/api/messages*` |
| `MUSIC_API_BASE_URL` | `API_BASE_URL` | Optional override for `/api/music*` |
| `GITHUB_API_BASE_URL` | `API_BASE_URL` | Optional override for `/api/github/contributions` |
| `NEXT_PUBLIC_SSE_BASE_URL` | *(same-origin)* | Optional direct backend origin for browser SSE streams (e.g. `https://api.rogcore.is-a.dev`) |
| `NEXT_PUBLIC_SITE_URL` | `https://rogerdy.dev` | Canonical site origin for OpenGraph, `robots.txt`, and `sitemap.xml` |

## Testing & Verification

Run backend tests:

```bash
cd backend
go test ./...
```

Run frontend tests, lint, and production build:

```bash
cd frontend
npm test
npm run lint
npm run build
```

## Documentation

- [Backend API overview](docs/api.md)
- [Deployment guide](docs/deployment.md)
- [OpenAPI 3.1 spec](docs/openapi.yaml)
- [Message Board API](docs/messageboard-api.md)
- [Music API](docs/music-api.md)
- [GitHub Contributions API](docs/github-api.md)
- [Adding project diagrams](docs/adding-project-diagrams.md)

## Known Limitations

- In-memory rate limiting, SSE subscriber fan-out, and GitHub caching assume a single Go process.
- SQLite uses `db.SetMaxOpenConns(1)` to avoid in-process `SQLITE_BUSY` write contention, trading write concurrency for simplicity on personal-site traffic.
- The message board includes rate limiting, a send-button cooldown, Unicode validation, word censoring, a read-only kill switch (`MESSAGES_DISABLED`), and admin soft-moderation (`DELETE /messages/{id}`), with no CAPTCHA or automated moderation queue.
- Track audio previews depend on Deezer catalog availability and short-lived signed URLs.
