package tests

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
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

func (r *sseRecorder) Header() http.Header { return r.header }
func (r *sseRecorder) WriteHeader(int)     {}
func (r *sseRecorder) Write(p []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.body.Write(p)
}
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

func setupHandlerAndRouter(t *testing.T) (*messageboard.Handler, http.Handler) {
	t.Helper()
	db, err := database.Open(context.Background(), filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	h := messageboard.NewHandler(db)
	h.SetPostLimiter(nil)
	h.SetAdminLimiter(nil)
	r := chi.NewRouter()
	r.Get("/messages/stream", h.StreamMessages)
	r.Route("/messages", h.MessageRouter)
	return h, r
}

func TestCensorDefaultAndCustomFile(t *testing.T) {
	// Default embedded censor masks profanity while preserving casing and avoiding false positives.
	def := messageboard.NewDefaultCensor()
	if got := def.Censor("Hello classic assistant!"); got != "Hello classic assistant!" {
		t.Errorf("default censor false positive: got %q", got)
	}
	if got := def.Censor("What the FUCK, shit!"); got != "What the ****, ****!" {
		t.Errorf("default censor unexpected output: got %q", got)
	}

	// Custom .txt file with comments, blank lines, case-insensitivity, multi-word phrase, whole-word boundaries.
	path := filepath.Join(t.TempDir(), "words.txt")
	content := strings.Join([]string{
		"# Header comment",
		"",
		"   ass   # inline comment",
		"Bad Word",
		"bad word", // duplicate
		"Hell",
		"",
	}, "\n")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("write words file: %v", err)
	}

	c, err := messageboard.NewCensorFromFile(path)
	if err != nil {
		t.Fatalf("NewCensorFromFile: %v", err)
	}

	cases := []struct {
		in   string
		want string
	}{
		{"class classic assistant hello pass", "class classic assistant hello pass"},
		{"you are an ASS!", "you are an ***!"},
		{"That is a bAd WoRd right there", "That is a *** **** right there"},
		{"Oh hell no", "Oh **** no"},
		{"", ""},
	}
	for _, tc := range cases {
		if got := c.Censor(tc.in); got != tc.want {
			t.Errorf("Censor(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	// Verify handler applies censor to both name and message_body before storing.
	h, r := setupHandlerAndRouter(t)
	h.SetCensor(c)
	rec := postJSON(t, r, `{"name":"ass","message_body":"class and bad word"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST censored got %d: %s", rec.Code, rec.Body.String())
	}
	var m msgResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &m); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if m.Name == nil || *m.Name != "***" || m.MessageBody != "class and *** ****" {
		t.Fatalf("unexpected censored message: %+v", m)
	}

	// Nil censor is a no-op.
	var nilCensor *messageboard.Censor
	if got := nilCensor.Censor("unchanged"); got != "unchanged" {
		t.Errorf("nil censor changed input: %q", got)
	}
}

func TestUnicodeValidationAndReservedNames(t *testing.T) {
	_, r := setupHandlerAndRouter(t)

	// Helpers build valid JSON payloads cleanly with raw unicode runes.
	makePayload := func(name *string, body string) string {
		req := map[string]any{"message_body": body}
		if name != nil {
			req["name"] = *name
		}
		b, err := json.Marshal(req)
		if err != nil {
			t.Fatalf("marshal payload: %v", err)
		}
		return string(b)
	}
	strPtr := func(s string) *string { return &s }

	cases := []struct {
		label string
		body  string
		want  int
	}{
		// Bidi overrides/isolates/marks
		{"bidi RLO in body", makePayload(nil, "hi\u202evec"), http.StatusBadRequest},
		{"bidi LRI in body", makePayload(nil, "hi\u2066vec"), http.StatusBadRequest},
		{"bidi PDI in body", makePayload(nil, "hi\u2069vec"), http.StatusBadRequest},
		{"bidi LRM in body", makePayload(nil, "hi\u200evec"), http.StatusBadRequest},
		{"bidi RLM in body", makePayload(nil, "hi\u200fvec"), http.StatusBadRequest},
		{"bidi ALM in body", makePayload(nil, "hi\u061cvec"), http.StatusBadRequest},
		{"bidi RLO in name", makePayload(strPtr("al\u202eice"), "hello"), http.StatusBadRequest},

		// Control characters
		{"NUL control char", makePayload(nil, "hi\x00there"), http.StatusBadRequest},
		{"newline control char", makePayload(nil, "hi\nthere"), http.StatusBadRequest},
		{"DEL control char", makePayload(nil, "hi\x7fthere"), http.StatusBadRequest},
		{"control char in name", makePayload(strPtr("bo\rb"), "hello"), http.StatusBadRequest},

		// Zero-width / invisible / combining-only
		{"zero-width only body", makePayload(nil, "\u200b\u200c\u200d\ufeff"), http.StatusBadRequest},
		{"zero-width only name", makePayload(strPtr("\u200b\ufeff"), "hello"), http.StatusBadRequest},
		{"combining marks only body", makePayload(nil, "\u0301\u0302"), http.StatusBadRequest},

		// Combining mark abuse
		{"3 consecutive combining marks body", makePayload(nil, "a\u0301\u0302\u0303"), http.StatusBadRequest},
		{"2 consecutive combining marks ok", makePayload(nil, "a\u0301\u0302"), http.StatusCreated},
		{"too many total combining marks body", makePayload(nil, strings.Repeat("a\u0301\u0302", 9)), http.StatusBadRequest},
		{"too many total combining marks name", makePayload(strPtr(strings.Repeat("a\u0301\u0302", 4)), "ok"), http.StatusBadRequest},

		// Reserved names (including spacing/casing/punctuation/combining variants)
		{"reserved rogerdy", makePayload(strPtr("rogerdy"), "hi"), http.StatusBadRequest},
		{"reserved spaced roger dy", makePayload(strPtr("r o g e r   d y"), "hi"), http.StatusBadRequest},
		{"reserved astral420", makePayload(strPtr("ASTRAL420"), "hi"), http.StatusBadRequest},
		{"reserved punctuated astral-420", makePayload(strPtr("As.Tr.Al_420!"), "hi"), http.StatusBadRequest},
		{"reserved combining rogerdy", makePayload(strPtr("r\u0301ogerdy"), "hi"), http.StatusBadRequest},

		// Normal non-reserved name works
		{"normal name ok", makePayload(strPtr("Roger"), "hi"), http.StatusCreated},
	}

	for _, tc := range cases {
		rec := postJSON(t, r, tc.body)
		if rec.Code != tc.want {
			t.Errorf("%s: got %d, want %d (%s)", tc.label, rec.Code, tc.want, rec.Body.String())
		}
	}
}

func TestKillSwitchDisablesPosting(t *testing.T) {
	h, r := setupHandlerAndRouter(t)
	h.SetPostDisabled(true)

	rec := postJSON(t, r, `{"message_body":"blocked"}`)
	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("POST with kill switch got %d, want 503 (%s)", rec.Code, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.Contains(ct, "application/json") {
		t.Errorf("expected JSON content type, got %q", ct)
	}

	getRec := httptest.NewRecorder()
	r.ServeHTTP(getRec, httptest.NewRequest(http.MethodGet, "/messages", nil))
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET with kill switch got %d, want 200", getRec.Code)
	}

	h.SetPostDisabled(false)
	rec = postJSON(t, r, `{"message_body":"allowed again"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST after re-enable got %d, want 201 (%s)", rec.Code, rec.Body.String())
	}
}

func TestDeleteMessageModerationAndSSE(t *testing.T) {
	h, r := setupHandlerAndRouter(t)
	h.SetAdminSecret("super-secret")

	// Seed a message
	seed := postJSON(t, r, `{"message_body":"to be removed"}`)
	if seed.Code != http.StatusCreated {
		t.Fatalf("seed POST got %d: %s", seed.Code, seed.Body.String())
	}
	var m msgResponse
	if err := json.Unmarshal(seed.Body.Bytes(), &m); err != nil {
		t.Fatalf("unmarshal seed: %v", err)
	}

	doDelete := func(path, secret string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodDelete, path, nil)
		if secret != "" {
			req.Header.Set("X-Admin-Secret", secret)
		}
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}

	// Missing and wrong secret -> 403
	if rec := doDelete("/messages/1", ""); rec.Code != http.StatusForbidden {
		t.Errorf("missing secret: got %d, want 403", rec.Code)
	}
	if rec := doDelete("/messages/1", "wrong"); rec.Code != http.StatusForbidden {
		t.Errorf("wrong secret: got %d, want 403", rec.Code)
	}

	// Invalid ID -> 400
	if rec := doDelete("/messages/abc", "super-secret"); rec.Code != http.StatusBadRequest {
		t.Errorf("invalid id: got %d, want 400", rec.Code)
	}
	if rec := doDelete("/messages/0", "super-secret"); rec.Code != http.StatusBadRequest {
		t.Errorf("zero id: got %d, want 400", rec.Code)
	}

	// Nonexistent message -> 404
	if rec := doDelete("/messages/999", "super-secret"); rec.Code != http.StatusNotFound {
		t.Errorf("nonexistent id: got %d, want 404", rec.Code)
	}

	// Open SSE stream to verify event: delete broadcast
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
		t.Fatal("timed out waiting for SSE initial flush")
	}

	// Valid delete -> 204
	if rec := doDelete("/messages/1", "super-secret"); rec.Code != http.StatusNoContent {
		t.Fatalf("valid delete: got %d, want 204 (%s)", rec.Code, rec.Body.String())
	}

	// Excluded from GET /messages
	listRec := httptest.NewRecorder()
	r.ServeHTTP(listRec, httptest.NewRequest(http.MethodGet, "/messages", nil))
	var lr listResponse
	if err := json.Unmarshal(listRec.Body.Bytes(), &lr); err != nil {
		t.Fatalf("unmarshal list: %v", err)
	}
	if len(lr.Messages) != 0 {
		t.Fatalf("expected hidden message excluded from list, got %+v", lr.Messages)
	}

	// Repeat delete -> 404
	if rec := doDelete("/messages/1", "super-secret"); rec.Code != http.StatusNotFound {
		t.Errorf("repeat delete: got %d, want 404", rec.Code)
	}

	// Verify SSE received event: delete with {"message_id":1}
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		body := sseRec.BodyString()
		if strings.Contains(body, "event: delete\n") && strings.Contains(body, `"message_id":1`) {
			cancel()
			<-done
			return
		}
		select {
		case <-sseRec.flushed:
		case <-time.After(15 * time.Millisecond):
		}
	}
	cancel()
	<-done
	t.Fatalf("SSE stream did not receive delete event: %q", sseRec.BodyString())
}

func TestSSEPerClientCapAndMaxLifetime(t *testing.T) {
	h, r := setupHandlerAndRouter(t)
	h.SetSSEGuard(httpx.NewSSEGuardWithPerClient(10, 1))
	h.SetMaxSSELifetime(200 * time.Millisecond)

	ctx1, cancel1 := context.WithCancel(context.Background())
	defer cancel1()
	req1 := httptest.NewRequest(http.MethodGet, "/messages/stream", nil).WithContext(ctx1)
	req1.RemoteAddr = "198.51.100.10:1234"
	rec1 := newSSERecorder()
	done1 := make(chan struct{})
	go func() {
		defer close(done1)
		r.ServeHTTP(rec1, req1)
	}()
	select {
	case <-rec1.flushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for client 1 SSE flush")
	}

	// Same client IP hits per-client cap -> 429 + Retry-After
	req1b := httptest.NewRequest(http.MethodGet, "/messages/stream", nil)
	req1b.RemoteAddr = "198.51.100.10:5678"
	rec1b := httptest.NewRecorder()
	r.ServeHTTP(rec1b, req1b)
	if rec1b.Code != http.StatusTooManyRequests {
		t.Fatalf("second SSE from same IP got %d, want 429 (%s)", rec1b.Code, rec1b.Body.String())
	}
	if rec1b.Header().Get("Retry-After") == "" {
		t.Errorf("expected Retry-After header on per-client 429")
	}

	// Different client IP still connects with 200 and auto-closes cleanly after maxSSELifetime.
	req2 := httptest.NewRequest(http.MethodGet, "/messages/stream", nil)
	req2.RemoteAddr = "203.0.113.20:4321"
	rec2 := newSSERecorder()
	done2 := make(chan struct{})
	go func() {
		defer close(done2)
		r.ServeHTTP(rec2, req2)
	}()
	select {
	case <-rec2.flushed:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for client 2 SSE flush")
	}
	if got := rec2.Header().Get("Content-Type"); got != "text/event-stream" {
		t.Errorf("client 2 Content-Type = %q, want text/event-stream", got)
	}
	select {
	case <-done2:
	case <-time.After(time.Second):
		t.Fatal("SSE stream did not auto-close after maxSSELifetime")
	}

	cancel1()
	<-done1
}

func TestStreamMessagesNonFlusherReturnsJSONError(t *testing.T) {
	_, r := setupHandlerAndRouter(t)

	// Minimal ResponseWriter without http.Flusher
	w := &nonFlushWriter{header: make(http.Header)}
	req := httptest.NewRequest(http.MethodGet, "/messages/stream", nil)
	r.ServeHTTP(w, req)

	if w.status != http.StatusInternalServerError {
		t.Fatalf("non-flusher status = %d, want 500", w.status)
	}
	if ct := w.header.Get("Content-Type"); !strings.Contains(ct, "application/json") {
		t.Errorf("non-flusher Content-Type = %q, want JSON", ct)
	}
}

type nonFlushWriter struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (w *nonFlushWriter) Header() http.Header         { return w.header }
func (w *nonFlushWriter) WriteHeader(status int)      { w.status = status }
func (w *nonFlushWriter) Write(p []byte) (int, error) { return w.body.Write(p) }
