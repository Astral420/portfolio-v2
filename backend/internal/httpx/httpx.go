package httpx

import (
	"encoding/json"
	"math"
	"net"
	"net/http"
	"strconv"
	"sync"
	"sync/atomic"
	"time"
)

const (
	defaultMaxLimiterEntries = 4096
	defaultSSEWriteTimeout   = 5 * time.Second
)

// WriteJSON writes v as JSON with the given HTTP status code.
func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// WriteError writes a JSON error payload {"error": msg} with status.
func WriteError(w http.ResponseWriter, status int, msg string) {
	WriteJSON(w, status, struct {
		Error string `json:"error"`
	}{Error: msg})
}

type windowEntry struct {
	count int
	reset time.Time
}

// RateLimiter is a lightweight fixed-window per-IP rate limiter with bounded memory.
type RateLimiter struct {
	limit      int
	window     time.Duration
	maxEntries int

	mu      sync.Mutex
	entries map[string]windowEntry
}

// NewRateLimiter creates a per-IP rate limiter allowing limit requests per window.
func NewRateLimiter(limit int, window time.Duration) *RateLimiter {
	return &RateLimiter{
		limit:      limit,
		window:     window,
		maxEntries: defaultMaxLimiterEntries,
		entries:    make(map[string]windowEntry),
	}
}

// Allow reports whether ip may proceed, returning the retry delay when limited.
func (l *RateLimiter) Allow(ip string) (bool, time.Duration) {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.entries) >= l.maxEntries {
		l.evictLocked(now)
	}

	e, ok := l.entries[ip]
	if !ok || !now.Before(e.reset) {
		l.entries[ip] = windowEntry{count: 1, reset: now.Add(l.window)}
		return true, 0
	}
	if e.count >= l.limit {
		return false, time.Until(e.reset)
	}
	e.count++
	l.entries[ip] = e
	return true, 0
}

func (l *RateLimiter) evictLocked(now time.Time) {
	for k, e := range l.entries {
		if !now.Before(e.reset) {
			delete(l.entries, k)
		}
	}
	if len(l.entries) < l.maxEntries {
		return
	}
	var oldestKey string
	var oldestReset time.Time
	first := true
	for k, e := range l.entries {
		if first || e.reset.Before(oldestReset) {
			oldestKey = k
			oldestReset = e.reset
			first = false
		}
	}
	if !first {
		delete(l.entries, oldestKey)
	}
}

// Middleware rejects requests exceeding the per-IP rate limit with 429 and Retry-After.
func (l *RateLimiter) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if l == nil || l.limit <= 0 {
			next.ServeHTTP(w, r)
			return
		}
		allowed, retryAfter := l.Allow(clientIP(r))
		if !allowed {
			secs := max(1, int(math.Ceil(retryAfter.Seconds())))
			w.Header().Set("Retry-After", strconv.Itoa(secs))
			WriteError(w, http.StatusTooManyRequests, "too many requests")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	if r.RemoteAddr != "" {
		return r.RemoteAddr
	}
	return "unknown"
}

// SSEGuard caps concurrent Server-Sent Events connections.
type SSEGuard struct {
	max    int64
	active atomic.Int64
}

// NewSSEGuard creates an SSEGuard allowing at most max concurrent connections.
func NewSSEGuard(max int64) *SSEGuard {
	return &SSEGuard{max: max}
}

// Acquire reserves one SSE connection slot, returning false when at capacity.
func (g *SSEGuard) Acquire() bool {
	if g == nil || g.max <= 0 {
		return true
	}
	for {
		cur := g.active.Load()
		if cur >= g.max {
			return false
		}
		if g.active.CompareAndSwap(cur, cur+1) {
			return true
		}
	}
}

// Release frees one SSE connection slot.
func (g *SSEGuard) Release() {
	if g == nil || g.max <= 0 {
		return
	}
	g.active.Add(-1)
}

// SetSSEHeaders writes standard headers for Server-Sent Events responses.
func SetSSEHeaders(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
}

// WriteSSE applies a short per-write deadline, runs fn, and flushes the stream.
func WriteSSE(w http.ResponseWriter, flusher http.Flusher, fn func(w http.ResponseWriter) error) error {
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(defaultSSEWriteTimeout))
	if err := fn(w); err != nil {
		return err
	}
	flusher.Flush()
	return nil
}
