# GitHub Contributions API

Standalone OpenAPI spec lives at [`docs/openapi.yaml`](./openapi.yaml).

## Environment Variables
| Variable | Default | Notes |
| --- | --- | --- |
| `GITHUB_TOKEN` | *(empty)* | GitHub token used for Bearer auth against `https://api.github.com/graphql` |
| `GITHUB_USERNAME` | `Astral420` | GitHub login whose contribution calendar is queried |

## Endpoint

### `GET /contributions`
Proxies the user's GitHub contribution calendar from GitHub's GraphQL API and returns a normalized JSON payload:

```json
{
  "total": 42,
  "cells": [
    {
      "date": "2026-01-01",
      "count": 0,
      "level": 0
    }
  ]
}
```

- `level` maps GitHub's `contributionLevel` enum to `0..3` (`NONE` → `0`, `FIRST_QUARTILE` → `1`, `SECOND_QUARTILE` → `2`, `THIRD_QUARTILE`/`FOURTH_QUARTILE` → `3`).

### Caching & Failure Behavior
- **In-memory cache:** Cached serialized JSON bytes are guarded by a `sync.RWMutex` with a **10-minute** TTL (`DefaultCacheTTL`).
- **Singleflight refreshes:** Concurrent misses or expirations coalesce under `singleflight.Group` so only one upstream call runs and swaps the cached snapshot. The upstream call uses a detached context with a **15s** timeout so a single canceled client request does not abort the shared refresh.
- **HTTP `Cache-Control`:**
  - Fresh / refreshed responses: `public, max-age=600, stale-while-revalidate=3600`
  - Stale fallback responses: `public, max-age=60, stale-while-revalidate=3600`
  - Cold `502` errors: no `Cache-Control` header
- **Upstream errors (e.g., GitHub 5xx):**
  - If a previous snapshot is cached, the handler logs a warning and serves the last snapshot with `200 OK`.
  - If no snapshot exists yet (cold cache), negative-caches the failure for **45 seconds** to avoid hammering GitHub upstream and returns `502 Bad Gateway` with `{"error":"failed to fetch github contributions"}`.

## Example
```sh
curl -i http://127.0.0.1:8080/contributions
```
