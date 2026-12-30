package tests

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/Astral420/portfolio-v2/internal/httpx"
)

func TestTrustedClientIPMiddleware(t *testing.T) {
	const secret = "test-bff-secret-0123456789abcdef"

	tests := []struct {
		name             string
		configuredSecret string
		remoteAddr       string
		headers          map[string]string
		wantIP           string
	}{
		{
			name:             "valid secret and IPv4 client IP",
			configuredSecret: secret,
			remoteAddr:       "127.0.0.1:45678",
			headers: map[string]string{
				httpx.HeaderBFFSecret: secret,
				httpx.HeaderClientIP:  "203.0.113.10",
			},
			wantIP: "203.0.113.10",
		},
		{
			name:             "valid secret unmaps IPv4-in-IPv6",
			configuredSecret: secret,
			remoteAddr:       "127.0.0.1:45678",
			headers: map[string]string{
				httpx.HeaderBFFSecret: secret,
				httpx.HeaderClientIP:  " ::ffff:203.0.113.42 ",
			},
			wantIP: "203.0.113.42",
		},
		{
			name:             "valid secret with invalid IP falls back to RemoteAddr",
			configuredSecret: secret,
			remoteAddr:       "[::ffff:192.0.2.5]:9000",
			headers: map[string]string{
				httpx.HeaderBFFSecret: secret,
				httpx.HeaderClientIP:  "not-an-ip",
				"X-Forwarded-For":     "203.0.113.99",
				"X-Real-IP":           "203.0.113.98",
			},
			wantIP: "192.0.2.5",
		},
		{
			name:             "wrong secret ignores all forwarded headers",
			configuredSecret: secret,
			remoteAddr:       "127.0.0.1:12345",
			headers: map[string]string{
				httpx.HeaderBFFSecret: "wrong-secret",
				httpx.HeaderClientIP:  "203.0.113.10",
				"X-Forwarded-For":     "203.0.113.11",
				"X-Real-IP":           "203.0.113.12",
			},
			wantIP: "127.0.0.1",
		},
		{
			name:             "missing secret ignores all forwarded headers",
			configuredSecret: secret,
			remoteAddr:       "127.0.0.1:12345",
			headers: map[string]string{
				httpx.HeaderClientIP: "203.0.113.10",
				"X-Forwarded-For":    "203.0.113.11",
				"X-Real-IP":          "203.0.113.12",
			},
			wantIP: "127.0.0.1",
		},
		{
			name:             "empty configured secret ignores headers even if caller sends header",
			configuredSecret: "",
			remoteAddr:       "127.0.0.1:12345",
			headers: map[string]string{
				httpx.HeaderBFFSecret: secret,
				httpx.HeaderClientIP:  "203.0.113.10",
				"X-Forwarded-For":     "203.0.113.11",
				"X-Real-IP":           "203.0.113.12",
			},
			wantIP: "127.0.0.1",
		},
		{
			name:             "empty RemoteAddr returns unknown",
			configuredSecret: "",
			remoteAddr:       "",
			wantIP:           "unknown",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var gotIP string
			handler := httpx.TrustedClientIPMiddleware(tc.configuredSecret)(
				http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					gotIP = httpx.ClientIP(r)
					w.WriteHeader(http.StatusOK)
				}),
			)

			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req.RemoteAddr = tc.remoteAddr
			for k, v := range tc.headers {
				req.Header.Set(k, v)
			}
			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)

			if gotIP != tc.wantIP {
				t.Fatalf("ClientIP() = %q, want %q", gotIP, tc.wantIP)
			}
		})
	}
}

func TestTrustedClientIPMiddlewareWithLoopbackRealIP(t *testing.T) {
	const secret = "test-bff-secret-0123456789abcdef"

	tests := []struct {
		name         string
		trustLoop    bool
		remoteAddr   string
		headers      map[string]string
		wantClientIP string
	}{
		{
			name:       "loopback X-Real-IP trusted when enabled",
			trustLoop:  true,
			remoteAddr: "127.0.0.1:45678",
			headers: map[string]string{
				httpx.HeaderRealIP: "198.51.100.25",
			},
			wantClientIP: "198.51.100.25",
		},
		{
			name:       "IPv6 loopback X-Real-IP unmapped and trusted when enabled",
			trustLoop:  true,
			remoteAddr: "[::1]:45678",
			headers: map[string]string{
				httpx.HeaderRealIP: "::ffff:198.51.100.26",
			},
			wantClientIP: "198.51.100.26",
		},
		{
			name:       "non-loopback X-Real-IP ignored even when enabled",
			trustLoop:  true,
			remoteAddr: "203.0.113.50:45678",
			headers: map[string]string{
				httpx.HeaderRealIP: "198.51.100.25",
			},
			wantClientIP: "203.0.113.50",
		},
		{
			name:       "valid BFF secret and X-Client-IP win over loopback X-Real-IP",
			trustLoop:  true,
			remoteAddr: "127.0.0.1:45678",
			headers: map[string]string{
				httpx.HeaderBFFSecret: secret,
				httpx.HeaderClientIP:  "198.51.100.10",
				httpx.HeaderRealIP:    "192.0.2.99",
			},
			wantClientIP: "198.51.100.10",
		},
		{
			name:       "loopback X-Real-IP ignored when disabled",
			trustLoop:  false,
			remoteAddr: "127.0.0.1:45678",
			headers: map[string]string{
				httpx.HeaderRealIP: "198.51.100.25",
			},
			wantClientIP: "127.0.0.1",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			var gotIP string
			handler := httpx.TrustedClientIPMiddlewareWithLoopbackRealIP(secret, tc.trustLoop)(
				http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					gotIP = httpx.ClientIP(r)
					w.WriteHeader(http.StatusOK)
				}),
			)

			req := httptest.NewRequest(http.MethodGet, "/", nil)
			req.RemoteAddr = tc.remoteAddr
			for k, v := range tc.headers {
				req.Header.Set(k, v)
			}
			rr := httptest.NewRecorder()
			handler.ServeHTTP(rr, req)

			if gotIP != tc.wantClientIP {
				t.Fatalf("ClientIP() = %q, want %q", gotIP, tc.wantClientIP)
			}
		})
	}
}

func TestRateLimiterUsesTrustedClientIP(t *testing.T) {
	const secret = "test-bff-secret-0123456789abcdef"
	rl := httpx.NewRateLimiter(1, 60e9)
	handler := httpx.TrustedClientIPMiddleware(secret)(
		rl.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
		})),
	)

	makeReq := func(ip string) int {
		req := httptest.NewRequest(http.MethodPost, "/messages", nil)
		req.RemoteAddr = "127.0.0.1:4000"
		req.Header.Set(httpx.HeaderBFFSecret, secret)
		req.Header.Set(httpx.HeaderClientIP, ip)
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		return rr.Code
	}

	if code := makeReq("203.0.113.1"); code != http.StatusOK {
		t.Fatalf("first request from ip1 = %d, want 200", code)
	}
	if code := makeReq("203.0.113.1"); code != http.StatusTooManyRequests {
		t.Fatalf("second request from ip1 = %d, want 429", code)
	}
	if code := makeReq("203.0.113.2"); code != http.StatusOK {
		t.Fatalf("first request from ip2 = %d, want 200", code)
	}
}

func TestSSEGuardPerClientAndGlobalCaps(t *testing.T) {
	g := httpx.NewSSEGuardWithPerClient(3, 2)

	// IP A takes 2 slots (hits per-client cap).
	for i := range 2 {
		ok, perClient := g.AcquireClient("203.0.113.1")
		if !ok || perClient {
			t.Fatalf("ipA acquire #%d = (%v, %v), want (true, false)", i+1, ok, perClient)
		}
	}

	// Third connection from IP A hits per-client cap (not global).
	if ok, perClient := g.AcquireClient("203.0.113.1"); ok || !perClient {
		t.Fatalf("ipA acquire #3 = (%v, %v), want (false, true)", ok, perClient)
	}

	// Distinct IP B can take the remaining global slot.
	if ok, perClient := g.AcquireClient("203.0.113.2"); !ok || perClient {
		t.Fatalf("ipB acquire #1 = (%v, %v), want (true, false)", ok, perClient)
	}

	// Global cap is now reached; a new IP C gets (false, false).
	if ok, perClient := g.AcquireClient("203.0.113.3"); ok || perClient {
		t.Fatalf("ipC acquire #1 at global cap = (%v, %v), want (false, false)", ok, perClient)
	}

	// Releasing IP A frees its slots.
	g.ReleaseClient("203.0.113.1")
	g.ReleaseClient("203.0.113.1")

	// IP C can now acquire.
	if ok, perClient := g.AcquireClient("203.0.113.3"); !ok || perClient {
		t.Fatalf("ipC acquire after release = (%v, %v), want (true, false)", ok, perClient)
	}
	g.ReleaseClient("203.0.113.2")
	g.ReleaseClient("203.0.113.3")

	// Verify all 3 global slots are free again after full release.
	for i := range 3 {
		ip := fmt.Sprintf("203.0.113.%d", 10+i)
		if ok, perClient := g.AcquireClient(ip); !ok || perClient {
			t.Fatalf("post-release acquire #%d = (%v, %v), want (true, false)", i+1, ok, perClient)
		}
	}
	if ok, _ := g.AcquireClient("203.0.113.99"); ok {
		t.Fatal("expected global cap to be reached after re-acquiring all 3 slots")
	}
	for i := range 3 {
		g.ReleaseClient(fmt.Sprintf("203.0.113.%d", 10+i))
	}
}

func TestSSEGuardBackwardsCompatibleAcquireRelease(t *testing.T) {
	g := httpx.NewSSEGuard(2)
	if !g.Acquire() {
		t.Fatal("first Acquire() failed")
	}
	if !g.Acquire() {
		t.Fatal("second Acquire() failed")
	}
	if g.Acquire() {
		t.Fatal("third Acquire() succeeded beyond global cap")
	}
	g.Release()
	if !g.Acquire() {
		t.Fatal("Acquire() failed after Release()")
	}
}

func TestSSEGuardConcurrentRace(t *testing.T) {
	g := httpx.NewSSEGuardWithPerClient(20, 4)

	var wg sync.WaitGroup
	for i := range 32 {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			ip := fmt.Sprintf("198.51.100.%d", id%8)
			for range 200 {
				if ok, _ := g.AcquireClient(ip); ok {
					g.ReleaseClient(ip)
				}
			}
		}(i)
	}
	wg.Wait()

	// Verify no global slots leaked after concurrent test.
	for i := range 20 {
		ip := fmt.Sprintf("198.51.101.%d", i)
		if ok, perClient := g.AcquireClient(ip); !ok || perClient {
			t.Fatalf("post-race acquire #%d = (%v, %v), want (true, false)", i+1, ok, perClient)
		}
	}
	if ok, _ := g.AcquireClient("198.51.101.99"); ok {
		t.Fatal("expected global cap to be reached after acquiring all 20 slots")
	}
	for i := range 20 {
		g.ReleaseClient(fmt.Sprintf("198.51.101.%d", i))
	}
}
