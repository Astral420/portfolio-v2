package tests

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/httpx"
	"github.com/Astral420/portfolio-v2/internal/messageboard"
	"github.com/go-chi/chi/v5"
)

type sseRecorder struct {
	mu      sync.Mutex
	header  http.Header
	body    strings.Builder
	flushed chan struct{}
}

func newSSERecorder() *sseRecorder {
	return &sseRecorder{
		header:  make(http.Header),
		flushed: make(chan struct{}, 4),
	}
}

func (r *sseRecorder) Header() http.Header         { return r.header }
func (r *sseRecorder) WriteHeader(int)             {}
func (r *sseRecorder) Write(p []byte) (int, error) { r.mu.Lock(); defer r.mu.Unlock(); return r.body.Write(p) }
func (r *sseRecorder) Flush() {
	select {
	case r.flushed <- struct{}{}:
	default:
	}
}
func (r *sseRecorder) BodyString() string { r.mu.Lock(); defer r.mu.Unlock(); return r.body.String() }

type msgResponse struct {
	MessageID   int64   `json:"message_id"`
	Name        *string `json:"name"`
	MessageBody string  `json:"message_body"`
	CreatedAt   string  `json:"created_at"`
}

type listResponse struct {
	Messages   []msgResponse `json:"messages"`
	NextBefore *int64        `json:"next_before"`
}

func setupRouter(t *testing.T) http.Handler {
	t.Helper()
	db, err := database.Open(context.Background(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	h := messageboard.NewHandler(db)
	h.SetPostLimiter(nil)
	r := chi.NewRouter()
	r.Get("/messages/stream", h.StreamMessages)
	r.Route("/messages", h.MessageRouter)
	return r
}

func postJSON(t *testing.T, r http.Handler, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/messages", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

func TestNullableNameTrimmingAndValidation(t *testing.T) {
	r := setupRouter(t)

	// Omitted name -> null, trimmed body
	rec := postJSON(t, r, `{"message_body":"  hello world  "}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var m1 msgResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &m1); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if m1.Name != nil || m1.MessageBody != "hello world" || m1.MessageID != 1 {
		t.Fatalf("unexpected message: %+v", m1)
	}

	// Explicit null name
	rec = postJSON(t, r, `{"name":null,"message_body":"anon"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var m2 msgResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &m2)
	if m2.Name != nil {
		t.Fatalf("expected nil name, got %q", *m2.Name)
	}

	// Whitespace-only name -> null
	rec = postJSON(t, r, `{"name":"   ","message_body":"spaces"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var m3 msgResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &m3)
	if m3.Name != nil {
		t.Fatalf("expected nil name for whitespace-only input, got %q", *m3.Name)
	}

	// Trimmed name with multi-byte UTF-8 runes (30 runes > 30 bytes)
	name30 := strings.Repeat("é", 30)
	rec = postJSON(t, r, `{"name":"  `+name30+`  ","message_body":"utf8 ok"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201 for 30-rune name, got %d: %s", rec.Code, rec.Body.String())
	}
	var m4 msgResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &m4)
	if m4.Name == nil || *m4.Name != name30 {
		t.Fatalf("unexpected trimmed name: %+v", m4.Name)
	}

	// Reject empty/whitespace body, oversized name/body, unknown field, trailing data, oversized payload
	cases := []struct {
		name string
		body string
		want int
	}{
		{"empty body", `{"message_body":"   "}`, http.StatusBadRequest},
		{"name too long", `{"name":"` + strings.Repeat("a", 31) + `","message_body":"ok"}`, http.StatusBadRequest},
		{"body too long", `{"message_body":"` + strings.Repeat("x", 256) + `"}`, http.StatusBadRequest},
		{"unknown field", `{"message_body":"ok","extra":1}`, http.StatusBadRequest},
		{"trailing json", `{"message_body":"ok"}{}`, http.StatusBadRequest},
		{"body cap exceeded", `{"message_body":"` + strings.Repeat("z", 5000) + `"}`, http.StatusRequestEntityTooLarge},
	}
	for _, tc := range cases {
		rec := postJSON(t, r, tc.body)
		if rec.Code != tc.want {
			t.Errorf("%s: got %d, want %d (%s)", tc.name, rec.Code, tc.want, rec.Body.String())
		}
	}
}

func TestPaginationByMessageIDNewestFirst(t *testing.T) {
	r := setupRouter(t)

	for _, body := range []string{"m1", "m2", "m3", "m4", "m5"} {
		rec := postJSON(t, r, `{"message_body":"`+body+`"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("seed %s failed: %d %s", body, rec.Code, rec.Body.String())
		}
	}

	// Page 1: newest 2 -> [5, 4], next_before=4
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/messages?limit=2", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("page 1: got %d %s", rec.Code, rec.Body.String())
	}
	var p1 listResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &p1); err != nil {
		t.Fatalf("unmarshal p1: %v", err)
	}
	if len(p1.Messages) != 2 || p1.Messages[0].MessageID != 5 || p1.Messages[1].MessageID != 4 {
		t.Fatalf("unexpected page 1 messages: %+v", p1.Messages)
	}
	if p1.NextBefore == nil || *p1.NextBefore != 4 {
		t.Fatalf("unexpected page 1 next_before: %v", p1.NextBefore)
	}

	// Page 2: before=4, limit=2 -> [3, 2], next_before=2
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/messages?limit=2&before=4", nil))
	var p2 listResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &p2)
	if len(p2.Messages) != 2 || p2.Messages[0].MessageID != 3 || p2.Messages[1].MessageID != 2 {
		t.Fatalf("unexpected page 2 messages: %+v", p2.Messages)
	}
	if p2.NextBefore == nil || *p2.NextBefore != 2 {
		t.Fatalf("unexpected page 2 next_before: %v", p2.NextBefore)
	}

	// Page 3: before=2, limit=2 -> [1], next_before=nil
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/messages?limit=2&before=2", nil))
	var p3 listResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &p3)
	if len(p3.Messages) != 1 || p3.Messages[0].MessageID != 1 || p3.NextBefore != nil {
		t.Fatalf("unexpected page 3: %+v", p3)
	}

	// Exact multiple of limit: limit=5 -> next_before=nil
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/messages?limit=5", nil))
	var exact listResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &exact)
	if len(exact.Messages) != 5 || exact.NextBefore != nil {
		t.Fatalf("expected 5 messages with nil next_before, got len=%d next=%v", len(exact.Messages), exact.NextBefore)
	}

	// Invalid before cursor -> 400
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/messages?before=abc", nil))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid before cursor, got %d", rec.Code)
	}
}

func TestStreamMessagesBroadcastsNewMessages(t *testing.T) {
	r := setupRouter(t)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	req := httptest.NewRequest(http.MethodGet, "/messages/stream", nil).WithContext(ctx)
	sseRec := newSSERecorder()

	done := make(chan struct{})
	go func() {
		defer close(done)
		r.ServeHTTP(sseRec, req)
	}()

	// Wait for initial SSE flush so subscriber is registered.
	select {
	case <-sseRec.flushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for SSE initial flush")
	}

	if got := sseRec.Header().Get("Content-Type"); got != "text/event-stream" {
		t.Errorf("Content-Type = %q, want text/event-stream", got)
	}

	// Invalid POST should not broadcast.
	if rec := postJSON(t, r, `{"message_body":"   "}`); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}

	// Valid POST should broadcast over SSE.
	if rec := postJSON(t, r, `{"name":"  Alice  ","message_body":"  hi sse  "}`); rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d", rec.Code)
	}

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		body := sseRec.BodyString()
		if strings.Contains(body, "event: message\n") && strings.Contains(body, `"message_body":"hi sse"`) {
			cancel()
			<-done
			if !strings.Contains(body, `"name":"Alice"`) {
				t.Errorf("expected trimmed name in SSE payload, got %q", body)
			}
			return
		}
		select {
		case <-sseRec.flushed:
		case <-time.After(15 * time.Millisecond):
		}
	}
	cancel()
	<-done
	t.Fatalf("SSE stream did not receive broadcast message: %q", sseRec.BodyString())
}

func TestPostRateLimitAndSSEConnectionCap(t *testing.T) {
	db, err := database.Open(context.Background(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	h := messageboard.NewHandler(db)
	h.SetPostLimiter(httpx.NewRateLimiter(1, time.Minute))
	h.SetSSEGuard(httpx.NewSSEGuard(1))

	r := chi.NewRouter()
	r.Get("/messages/stream", h.StreamMessages)
	r.Route("/messages", h.MessageRouter)

	if rec := postJSON(t, r, `{"message_body":"first"}`); rec.Code != http.StatusCreated {
		t.Fatalf("first POST got %d, want 201", rec.Code)
	}
	limited := postJSON(t, r, `{"message_body":"second"}`)
	if limited.Code != http.StatusTooManyRequests {
		t.Fatalf("second POST got %d, want 429", limited.Code)
	}
	if limited.Header().Get("Retry-After") == "" {
		t.Fatalf("expected Retry-After header on 429")
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	sseRec := newSSERecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		r.ServeHTTP(sseRec, httptest.NewRequest(http.MethodGet, "/messages/stream", nil).WithContext(ctx))
	}()
	select {
	case <-sseRec.flushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for first SSE connection")
	}

	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/messages/stream", nil))
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("second SSE got %d, want 503", rec.Code)
	}
	cancel()
	<-done
}
