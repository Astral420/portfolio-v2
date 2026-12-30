package github

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/Astral420/portfolio-v2/internal/httpx"
	"github.com/go-chi/chi/v5"
	"golang.org/x/sync/singleflight"
)

const (
	DefaultCacheTTL         = 10 * time.Minute
	DefaultNegativeCacheTTL = 45 * time.Second
	cacheControl            = "public, max-age=600, stale-while-revalidate=3600"
	refreshTimeout          = 15 * time.Second
)

var errNegativeCached = errors.New("github contributions negative cache active")

type Handler struct {
	client           *Client
	logger           *slog.Logger
	cacheTTL         time.Duration
	negativeCacheTTL time.Duration

	mu          sync.RWMutex
	group       singleflight.Group
	cached      []byte
	cachedAt    time.Time
	negCachedAt time.Time
}

func NewHandler(client *Client, logger *slog.Logger) *Handler {
	return &Handler{
		client:           client,
		logger:           logger,
		cacheTTL:         DefaultCacheTTL,
		negativeCacheTTL: DefaultNegativeCacheTTL,
	}
}

func (h *Handler) SetCacheTTL(d time.Duration) {
	h.mu.Lock()
	h.cacheTTL = d
	h.mu.Unlock()
}

func (h *Handler) SetNegativeCacheTTL(d time.Duration) {
	h.mu.Lock()
	h.negativeCacheTTL = d
	h.mu.Unlock()
}

func (h *Handler) GitHubRouter(r chi.Router) {
	r.Get("/", h.FetchContributions)
}

func (h *Handler) FetchContributions(w http.ResponseWriter, r *http.Request) {
	h.mu.RLock()
	snapshot := h.cached
	fresh := len(snapshot) > 0 && time.Since(h.cachedAt) < h.cacheTTL
	negFresh := len(snapshot) == 0 && h.negativeCacheTTL > 0 && !h.negCachedAt.IsZero() && time.Since(h.negCachedAt) < h.negativeCacheTTL
	h.mu.RUnlock()

	if fresh {
		writeJSON(w, snapshot, cacheControl)
		return
	}
	if negFresh {
		httpx.WriteError(w, http.StatusBadGateway, "failed to fetch github contributions")
		return
	}

	v, err, _ := h.group.Do("contributions", func() (any, error) {
		h.mu.RLock()
		ttl := h.cacheTTL
		negTTL := h.negativeCacheTTL
		if len(h.cached) > 0 && time.Since(h.cachedAt) < ttl {
			data := h.cached
			h.mu.RUnlock()
			return data, nil
		}
		if len(h.cached) == 0 && negTTL > 0 && !h.negCachedAt.IsZero() && time.Since(h.negCachedAt) < negTTL {
			h.mu.RUnlock()
			return nil, errNegativeCached
		}
		h.mu.RUnlock()

		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), refreshTimeout)
		defer cancel()

		contributions, err := h.client.FetchContributions(ctx)
		if err != nil {
			h.mu.Lock()
			if len(h.cached) == 0 {
				h.negCachedAt = time.Now()
			}
			h.mu.Unlock()
			return nil, err
		}
		data, err := json.Marshal(contributions)
		if err != nil {
			h.mu.Lock()
			if len(h.cached) == 0 {
				h.negCachedAt = time.Now()
			}
			h.mu.Unlock()
			return nil, err
		}

		h.mu.Lock()
		h.cached = data
		h.cachedAt = time.Now()
		h.negCachedAt = time.Time{}
		h.mu.Unlock()

		return data, nil
	})
	if err != nil {
		if h.logger != nil && !errors.Is(err, errNegativeCached) {
			h.logger.Warn("failed to refresh github contributions", "err", err)
		}
		if len(snapshot) > 0 {
			writeJSON(w, snapshot, "public, max-age=60, stale-while-revalidate=3600")
			return
		}
		httpx.WriteError(w, http.StatusBadGateway, "failed to fetch github contributions")
		return
	}

	writeJSON(w, v.([]byte), cacheControl)
}

func writeJSON(w http.ResponseWriter, data []byte, cc string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", cc)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}
