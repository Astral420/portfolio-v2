package tests

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Astral420/portfolio-v2/internal/github"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func sampleGraphQLResponse(total int) string {
	return `{"data":{"user":{"contributionsCollection":{"contributionCalendar":{` +
		`"totalContributions":` + jsonInt(total) + `,` +
		`"weeks":[{"contributionDays":[` +
		`{"date":"2026-01-01","contributionCount":0,"contributionLevel":"NONE"},` +
		`{"date":"2026-01-02","contributionCount":2,"contributionLevel":"FIRST_QUARTILE"},` +
		`{"date":"2026-01-03","contributionCount":5,"contributionLevel":"SECOND_QUARTILE"},` +
		`{"date":"2026-01-04","contributionCount":9,"contributionLevel":"THIRD_QUARTILE"},` +
		`{"date":"2026-01-05","contributionCount":14,"contributionLevel":"FOURTH_QUARTILE"}` +
		`]}]}}}}}`
}

func jsonInt(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func TestHandlerCacheSingleflightAndStaleFallback(t *testing.T) {
	var calls atomic.Int32
	var failUpstream atomic.Bool

	client := github.NewClient(&http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			if got := r.Header.Get("Authorization"); got != "Bearer test-token" {
				t.Errorf("unexpected auth header: %q", got)
			}
			calls.Add(1)
			time.Sleep(25 * time.Millisecond)

			if failUpstream.Load() {
				return &http.Response{
					StatusCode: http.StatusBadGateway,
					Body:       io.NopCloser(strings.NewReader("upstream down")),
				}, nil
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": {"application/json"}},
				Body:       io.NopCloser(strings.NewReader(sampleGraphQLResponse(42))),
			}, nil
		}),
	}, "test-token", "Astral420")

	h := github.NewHandler(client, nil)

	// Concurrent cold-cache requests should coalesce into one upstream call.
	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			req := httptest.NewRequest(http.MethodGet, "/contributions", nil)
			rec := httptest.NewRecorder()
			h.FetchContributions(rec, req)
			if rec.Code != http.StatusOK {
				t.Errorf("expected 200, got %d", rec.Code)
			}
			if cc := rec.Header().Get("Cache-Control"); cc == "" {
				t.Errorf("expected Cache-Control header to be set")
			}
		}()
	}
	wg.Wait()

	if got := calls.Load(); got != 1 {
		t.Fatalf("expected 1 upstream call via singleflight, got %d", got)
	}

	// Subsequent warm-cache request should not call upstream.
	rec := httptest.NewRecorder()
	h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var payload github.Contributions
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	if payload.Total != 42 || len(payload.Cells) != 5 {
		t.Fatalf("unexpected payload: %+v", payload)
	}
	if payload.Cells[0].Level != 0 || payload.Cells[1].Level != 1 || payload.Cells[2].Level != 2 || payload.Cells[3].Level != 3 || payload.Cells[4].Level != 3 {
		t.Fatalf("unexpected levels: %+v", payload.Cells)
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("expected cached response without new upstream call, got %d", got)
	}

	// Expire cache and simulate 5xx from GitHub: should serve stale snapshot.
	h.SetCacheTTL(0)
	failUpstream.Store(true)

	rec = httptest.NewRecorder()
	h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected stale 200 on upstream 5xx, got %d", rec.Code)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil || payload.Total != 42 {
		t.Fatalf("expected stale payload total=42, got %+v (err=%v)", payload, err)
	}
}

func TestHandlerColdFailureReturns502(t *testing.T) {
	client := github.NewClient(&http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			return &http.Response{
				StatusCode: http.StatusInternalServerError,
				Body:       io.NopCloser(strings.NewReader("boom")),
			}, nil
		}),
	}, "test-token", "Astral420")

	h := github.NewHandler(client, nil)
	rec := httptest.NewRecorder()
	h.FetchContributions(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("expected 502 on cold upstream error, got %d", rec.Code)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "" {
		t.Fatalf("did not expect Cache-Control on error response, got %q", cc)
	}
}
