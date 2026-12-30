package tests

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Astral420/portfolio-v2/internal/github"
)

func TestSecurityL6NegativeCachingPreventsUpstreamStorm(t *testing.T) {
	var calls atomic.Int32
	client := github.NewClient(&http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			calls.Add(1)
			return &http.Response{
				StatusCode: http.StatusInternalServerError,
				Body:       io.NopCloser(strings.NewReader("upstream failure")),
			}, nil
		}),
	}, "test-token", "Astral420")

	h := github.NewHandler(client, nil)

	for i := 1; i <= 2; i++ {
		rec := httptest.NewRecorder()
		h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
		if rec.Code != http.StatusBadGateway {
			t.Fatalf("call %d: got status %d, want 502", i, rec.Code)
		}
	}

	if got := calls.Load(); got != 1 {
		t.Fatalf("upstream calls on repeated cold failures = %d, want 1 (negative caching)", got)
	}
}

func TestNegativeCacheExpiryRetriesAndRecovers(t *testing.T) {
	var calls atomic.Int32
	var failUpstream atomic.Bool
	failUpstream.Store(true)

	client := github.NewClient(&http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			calls.Add(1)
			if failUpstream.Load() {
				return &http.Response{
					StatusCode: http.StatusInternalServerError,
					Body:       io.NopCloser(strings.NewReader("upstream failure")),
				}, nil
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": {"application/json"}},
				Body:       io.NopCloser(strings.NewReader(sampleGraphQLResponse(77))),
			}, nil
		}),
	}, "test-token", "Astral420")

	h := github.NewHandler(client, nil)
	h.SetNegativeCacheTTL(20 * time.Millisecond)

	// First request fails cold and populates negative cache.
	rec := httptest.NewRecorder()
	h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("first call: got status %d, want 502", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "" {
		t.Fatalf("first call: expected empty Cache-Control, got %q", cc)
	}
	var errBody struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &errBody); err != nil || errBody.Error != "failed to fetch github contributions" {
		t.Fatalf("first call: unexpected error body %q (err=%v)", rec.Body.String(), err)
	}

	// Second immediate request hits negative cache without calling upstream.
	rec = httptest.NewRecorder()
	h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("cached failure call: got status %d, want 502", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "" {
		t.Fatalf("cached failure call: expected empty Cache-Control, got %q", cc)
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("upstream calls during negative cache window = %d, want 1", got)
	}

	// Wait for negative cache TTL to expire and allow upstream to recover.
	time.Sleep(35 * time.Millisecond)
	failUpstream.Store(false)

	rec = httptest.NewRecorder()
	h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("recovery call: got status %d, want 200", rec.Code)
	}
	var payload github.Contributions
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil || payload.Total != 77 {
		t.Fatalf("recovery call: unexpected payload %+v (err=%v)", payload, err)
	}
	if got := calls.Load(); got != 2 {
		t.Fatalf("upstream calls after negative cache expiry = %d, want 2", got)
	}

	// Subsequent request should serve warm cache (negative cache cleared).
	rec = httptest.NewRecorder()
	h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("warm cache call: got status %d, want 200", rec.Code)
	}
	if got := calls.Load(); got != 2 {
		t.Fatalf("upstream calls after recovery = %d, want 2", got)
	}
}
