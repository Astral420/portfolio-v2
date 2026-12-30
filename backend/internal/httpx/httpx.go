package httpx

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"math"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// HeaderBFFSecret authenticates requests forwarded by the trusted Next.js BFF.
	HeaderBFFSecret = "X-BFF-Secret"
	// HeaderClientIP carries the visitor IP forwarded by the trusted Next.js BFF.
	HeaderClientIP = "X-Client-IP"
	// HeaderRealIP carries the visitor IP overwritten by a trusted local reverse proxy (e.g. Caddy).
	HeaderRealIP = "X-Real-IP"

	defaultMaxLimiterEntries = 4096
	defaultSSEWriteTimeout   = 5 * time.Second
	defaultSSEMaxPerClient   = 4
)

type clientIPContextKey struct{}

func parseCanonicalIP(raw string) (string, bool) {
	if raw == "" {
		return "", false
	}
	addr, err := netip.ParseAddr(raw)
	if err != nil {
		return "", false
	}
	return addr.Unmap().String(), true
}

func remoteAddrIP(r *http.Request) string {
	if r == nil {
		return "unknown"
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	host = strings.TrimSpace(host)
	if ip, ok := parseCanonicalIP(host); ok {
		return ip
	}
	if host != "" {
		return host
	}
	return "unknown"
}

func isLoopbackRemoteAddr(r *http.Request) bool {
	if r == nil {
		return false
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	addr, err := netip.ParseAddr(strings.TrimSpace(host))
	if err != nil {
		return false
	}
	return addr.Unmap().IsLoopback()
}

// TrustedClientIPMiddleware stores X-Client-IP in the request context only when
// bffSecret is configured and matches X-BFF-Secret in constant time.
func TrustedClientIPMiddleware(bffSecret string) func(http.Handler) http.Handler {
	return TrustedClientIPMiddlewareWithLoopbackRealIP(bffSecret, false)
}

// TrustedClientIPMiddlewareWithLoopbackRealIP trusts X-Client-IP when X-BFF-Secret
// matches in constant time (always taking precedence). Otherwise, when
// trustLoopbackRealIP is true and the TCP peer is loopback (127.0.0.0/8 or ::1),
// it trusts X-Real-IP set by a local reverse proxy such as Caddy.
func TrustedClientIPMiddlewareWithLoopbackRealIP(bffSecret string, trustLoopbackRealIP bool) func(http.Handler) http.Handler {
	secretBytes := []byte(bffSecret)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if len(secretBytes) > 0 &&
				subtle.ConstantTimeCompare([]byte(r.Header.Get(HeaderBFFSecret)), secretBytes) == 1 {
				if ip, ok := parseCanonicalIP(strings.TrimSpace(r.Header.Get(HeaderClientIP))); ok {
					ctx := context.WithValue(r.Context(), clientIPContextKey{}, ip)
					r = r.WithContext(ctx)
					next.ServeHTTP(w, r)
					return
				}
			}
			if trustLoopbackRealIP && isLoopbackRemoteAddr(r) {
				if ip, ok := parseCanonicalIP(strings.TrimSpace(r.Header.Get(HeaderRealIP))); ok {
					ctx := context.WithValue(r.Context(), clientIPContextKey{}, ip)
					r = r.WithContext(ctx)
				}
			}
			next.ServeHTTP(w, r)
		})
	}
}

// ClientIP returns the trusted client IP from context if present, otherwise a
// canonicalized fallback derived from r.RemoteAddr.
func ClientIP(r *http.Request) string {
	if r != nil {
		if ip, ok := r.Context().Value(clientIPContextKey{}).(string); ok && ip != "" {
			return ip
		}
	}
	return remoteAddrIP(r)
}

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
		allowed, retryAfter := l.Allow(ClientIP(r))
		if !allowed {
			secs := max(1, int(math.Ceil(retryAfter.Seconds())))
			w.Header().Set("Retry-After", strconv.Itoa(secs))
			WriteError(w, http.StatusTooManyRequests, "too many requests")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// SSEGuard caps concurrent Server-Sent Events connections globally and per client IP.
type SSEGuard struct {
	maxGlobal    int
	maxPerClient int

	mu       sync.Mutex
	active   int
	byClient map[string]int
}

// NewSSEGuard creates an SSEGuard allowing at most maxGlobal concurrent connections
// and defaultSSEMaxPerClient (4) concurrent connections per client IP.
func NewSSEGuard(maxGlobal int64) *SSEGuard {
	return NewSSEGuardWithPerClient(int(maxGlobal), defaultSSEMaxPerClient)
}

// NewSSEGuardWithPerClient creates an SSEGuard with explicit global and per-client limits.
func NewSSEGuardWithPerClient(maxGlobal, maxPerClient int) *SSEGuard {
	return &SSEGuard{
		maxGlobal:    maxGlobal,
		maxPerClient: maxPerClient,
		byClient:     make(map[string]int),
	}
}

// AcquireClient reserves one SSE connection slot for ip.
// It checks the global cap first (returning allowed=false, perClientExceeded=false)
// and then the per-client cap (returning allowed=false, perClientExceeded=true).
func (g *SSEGuard) AcquireClient(ip string) (allowed bool, perClientExceeded bool) {
	if g == nil {
		return true, false
	}
	g.mu.Lock()
	defer g.mu.Unlock()

	if g.maxGlobal > 0 && g.active >= g.maxGlobal {
		return false, false
	}
	if ip != "" && g.maxPerClient > 0 && g.byClient[ip] >= g.maxPerClient {
		return false, true
	}
	g.active++
	if ip != "" {
		if g.byClient == nil {
			g.byClient = make(map[string]int)
		}
		g.byClient[ip]++
	}
	return true, false
}

// ReleaseClient frees one SSE connection slot previously reserved for ip.
func (g *SSEGuard) ReleaseClient(ip string) {
	if g == nil {
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()

	if g.active > 0 {
		g.active--
	}
	if ip != "" && g.byClient != nil {
		if count := g.byClient[ip]; count <= 1 {
			delete(g.byClient, ip)
		} else {
			g.byClient[ip] = count - 1
		}
	}
}

// Acquire reserves one SSE connection slot, returning false when at capacity.
func (g *SSEGuard) Acquire() bool {
	ok, _ := g.AcquireClient("")
	return ok
}

// Release frees one SSE connection slot.
func (g *SSEGuard) Release() {
	g.ReleaseClient("")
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
