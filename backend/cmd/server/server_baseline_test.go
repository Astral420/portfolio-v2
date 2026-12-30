package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Astral420/portfolio-v2/internal/config"
	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/github"
	"github.com/Astral420/portfolio-v2/internal/httpx"
	"github.com/Astral420/portfolio-v2/internal/messageboard"
	"github.com/Astral420/portfolio-v2/internal/music/spotify"
	"github.com/go-chi/chi/v5/middleware"
)

const testAdminSecret = "test-admin-secret-0123456789abcdef"

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

type sseRecorder struct {
	mu         sync.Mutex
	header     http.Header
	statusCode int
	body       strings.Builder
	flushed    chan struct{}
}

func newSSERecorder() *sseRecorder {
	return &sseRecorder{
		header:     make(http.Header),
		statusCode: http.StatusOK,
		flushed:    make(chan struct{}, 8),
	}
}

func (r *sseRecorder) Header() http.Header { return r.header }

func (r *sseRecorder) WriteHeader(code int) {
	r.mu.Lock()
	r.statusCode = code
	r.mu.Unlock()
}

func (r *sseRecorder) StatusCode() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.statusCode
}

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

func (r *sseRecorder) BodyString() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.body.String()
}

func newBaselineTestServer(t *testing.T, ghTransport http.RoundTripper, spotifyAuth *spotify.Auth) *Server {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)

	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	cfg := config.DefaultConfig()
	cfg.MusicLoginSecret = testAdminSecret

	queries := database.New(db)
	ghHTTP := &http.Client{Transport: ghTransport, Timeout: 5 * time.Second}
	ghClient := github.NewClient(ghHTTP, "test-gh-token", "Astral420")

	messageHandler := messageboard.NewHandler(db)
	messageHandler.SetLogger(logger)
	messageHandler.SetShutdownContext(ctx)
	messageHandler.SetAdminSecret(testAdminSecret)

	musicHandler := spotify.NewHandler(queries, spotifyAuth, nil, nil, testAdminSecret)
	musicHandler.SetLogger(logger)
	musicHandler.SetShutdownContext(ctx)
	t.Cleanup(func() {
		cancel()
		musicHandler.Wait()
	})

	return &Server{
		cfg:            cfg,
		messageHandler: messageHandler,
		musicHandler:   musicHandler,
		gitHubHandler:  github.NewHandler(ghClient, logger),
		logger:         logger,
	}
}

func TestBaselineServerHealthAndCRUDAndCORS(t *testing.T) {
	var ghCalls atomic.Int32
	ghTransport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		ghCalls.Add(1)
		body := `{"data":{"user":{"contributionsCollection":{"contributionCalendar":{` +
			`"totalContributions":7,"weeks":[{"contributionDays":[` +
			`{"date":"2026-01-01","contributionCount":7,"contributionLevel":"THIRD_QUARTILE"}` +
			`]}]}}}}}`
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"application/json"}},
			Body:       io.NopCloser(strings.NewReader(body)),
		}, nil
	})

	handler := newBaselineTestServer(t, ghTransport, nil).routes()

	// Health check
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/health", nil))
	if rec.Code != http.StatusOK || rec.Body.String() != "ok" {
		t.Fatalf("GET /health = (%d, %q), want (200, \"ok\")", rec.Code, rec.Body.String())
	}

	// Post two messages and paginate
	var firstID int64
	for i, body := range []string{`{"message_body":"first"}`, `{"name":"Alice","message_body":"second"}`} {
		req := httptest.NewRequest(http.MethodPost, "/messages", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = "198.51.100.1:1000"
		rec = httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("POST /messages #%d = (%d, %s), want 201", i+1, rec.Code, rec.Body.String())
		}
		if i == 0 {
			var created struct {
				MessageID int64 `json:"message_id"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
				t.Fatalf("decode created: %v", err)
			}
			firstID = created.MessageID
		}
	}

	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/messages?limit=1", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /messages?limit=1 = %d, want 200", rec.Code)
	}
	var page1 struct {
		Messages []struct {
			MessageID int64 `json:"message_id"`
		} `json:"messages"`
		NextBefore *int64 `json:"next_before"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &page1); err != nil {
		t.Fatalf("decode page1: %v", err)
	}
	if len(page1.Messages) != 1 || page1.NextBefore == nil {
		t.Fatalf("unexpected page1: %+v", page1)
	}

	reqPage2 := httptest.NewRequest(http.MethodGet, "/messages?limit=1&before="+strconvFormatInt(*page1.NextBefore), nil)
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, reqPage2)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET page2 = %d, want 200", rec.Code)
	}
	var page2 struct {
		Messages []struct {
			MessageID int64 `json:"message_id"`
		} `json:"messages"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &page2); err != nil {
		t.Fatalf("decode page2: %v", err)
	}
	if len(page2.Messages) != 1 || page2.Messages[0].MessageID != firstID {
		t.Fatalf("page2 = %+v, want message_id=%d", page2, firstID)
	}

	// Music empty lists
	for _, p := range []string{"/music/recent", "/music/albums", "/music/artists"} {
		rec = httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "[]" {
			t.Fatalf("GET %s = (%d, %q), want (200, \"[]\")", p, rec.Code, rec.Body.String())
		}
	}

	// Contributions caching
	for i := range 2 {
		rec = httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/contributions", nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET /contributions #%d = (%d, %s), want 200", i+1, rec.Code, rec.Body.String())
		}
		var gh struct {
			Total int               `json:"total"`
			Cells []json.RawMessage `json:"cells"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &gh); err != nil {
			t.Fatalf("decode contributions: %v", err)
		}
		if gh.Total != 7 || len(gh.Cells) != 1 {
			t.Fatalf("unexpected contributions payload: %+v", gh)
		}
	}
	if got := ghCalls.Load(); got != 1 {
		t.Fatalf("github upstream calls = %d, want 1 (cached)", got)
	}

	// CORS allowed vs disallowed
	allowedReq := httptest.NewRequest(http.MethodGet, "/health", nil)
	allowedReq.Header.Set("Origin", "http://localhost:3000")
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, allowedReq)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:3000" {
		t.Fatalf("allowed origin header = %q, want http://localhost:3000", got)
	}

	disallowedReq := httptest.NewRequest(http.MethodGet, "/health", nil)
	disallowedReq.Header.Set("Origin", "https://evil.example")
	rec = httptest.NewRecorder()
	handler.ServeHTTP(rec, disallowedReq)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Fatalf("disallowed origin unexpectedly echoed: %q", got)
	}
}

func strconvFormatInt(n int64) string {
	b, _ := json.Marshal(n)
	return string(b)
}

func TestBaselineServerSSESurvivesReadTimeoutAndStreams(t *testing.T) {
	srv := newBaselineTestServer(t, nil, nil)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	httpSrv := &http.Server{
		Handler:     srv.routes(),
		ReadTimeout: 250 * time.Millisecond,
	}
	go func() {
		_ = httpSrv.Serve(ln)
	}()
	t.Cleanup(func() {
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = httpSrv.Shutdown(shutdownCtx)
	})

	baseURL := "http://" + ln.Addr().String()
	streamCtx, streamCancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer streamCancel()

	req, err := http.NewRequestWithContext(streamCtx, http.MethodGet, baseURL+"/messages/stream", nil)
	if err != nil {
		t.Fatalf("new request: %v", err)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("connect sse: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("sse status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/event-stream") {
		t.Fatalf("sse content-type = %q, want text/event-stream", ct)
	}

	reader := bufio.NewReader(resp.Body)
	// Read initial comment frame to confirm subscriber registration.
	line, err := reader.ReadString('\n')
	if err != nil {
		t.Fatalf("read initial sse frame: %v", err)
	}
	if !strings.HasPrefix(line, ":") {
		t.Fatalf("unexpected initial sse line: %q", line)
	}

	// Wait past ReadTimeout (250ms).
	time.Sleep(350 * time.Millisecond)

	postResp, err := http.Post(baseURL+"/messages", "application/json", strings.NewReader(`{"message_body":"after-timeout"}`))
	if err != nil {
		t.Fatalf("post message: %v", err)
	}
	_ = postResp.Body.Close()
	if postResp.StatusCode != http.StatusCreated {
		t.Fatalf("post status = %d, want 201", postResp.StatusCode)
	}

	var gotEvent, gotData bool
	for range 10 {
		l, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("read sse broadcast failed: %v", err)
		}
		if strings.HasPrefix(l, "event: message") {
			gotEvent = true
		}
		if strings.Contains(l, `"message_body":"after-timeout"`) {
			gotData = true
			break
		}
	}
	if !gotEvent || !gotData {
		t.Fatalf("missing expected SSE event/data (gotEvent=%v, gotData=%v)", gotEvent, gotData)
	}
}

func TestBaselineH1SpoofedForwardedHeadersDoNotBypassRateLimit(t *testing.T) {
	handler := newBaselineTestServer(t, nil, nil).routes()

	for i := 1; i <= 12; i++ {
		req := httptest.NewRequest(http.MethodPost, "/messages", strings.NewReader(`{"message_body":"hello"}`))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = "198.51.100.10:12345"
		spoofIP := "203.0.113." + strconvFormatInt(int64(i))
		req.Header.Set("X-Forwarded-For", spoofIP)
		req.Header.Set("X-Real-IP", spoofIP)

		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if i <= 10 {
			if rec.Code != http.StatusCreated {
				t.Fatalf("request %d: got %d, want 201", i, rec.Code)
			}
		} else {
			if rec.Code != http.StatusTooManyRequests {
				t.Fatalf("request %d: got %d, want 429 (spoofed headers bypassed limiter)", i, rec.Code)
			}
			if rec.Header().Get("Retry-After") == "" {
				t.Fatalf("request %d: expected Retry-After header on 429", i)
			}
		}
	}
}

func TestSecurityH2GuestbookAbuseAndModeration(t *testing.T) {
	handler := newBaselineTestServer(t, nil, nil).routes()

	post := func(ip, body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/messages", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = ip + ":12345"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}

	t.Run("rejects_bidi_override", func(t *testing.T) {
		rec := post("198.51.100.1", `{"message_body":"hello \u202e world"}`)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("bidi override: got %d, want 400 (body: %s)", rec.Code, rec.Body.String())
		}
	})

	t.Run("rejects_zero_width_only", func(t *testing.T) {
		rec := post("198.51.100.2", `{"message_body":"\u200b\u200c\u200d\ufeff"}`)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("zero-width only: got %d, want 400 (body: %s)", rec.Code, rec.Body.String())
		}
	})

	t.Run("rejects_excessive_combining_marks", func(t *testing.T) {
		payload, _ := json.Marshal(map[string]string{
			"message_body": "a" + strings.Repeat("\u0301", 50),
		})
		rec := post("198.51.100.3", string(payload))
		if rec.Code != http.StatusBadRequest {
			t.Errorf("excessive combining marks: got %d, want 400 (body: %s)", rec.Code, rec.Body.String())
		}
	})

	t.Run("rejects_reserved_author_name", func(t *testing.T) {
		rec := post("198.51.100.4", `{"name":"Roger Dy","message_body":"impersonation test"}`)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("reserved author name: got %d, want 400 (body: %s)", rec.Code, rec.Body.String())
		}
	})

	t.Run("admin_can_delete_message_and_unauth_rejected", func(t *testing.T) {
		rec := post("198.51.100.5", `{"message_body":"to be moderated"}`)
		if rec.Code != http.StatusCreated {
			t.Fatalf("seed message: got %d, want 201", rec.Code)
		}
		var created struct {
			MessageID int64 `json:"message_id"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
			t.Fatalf("decode created: %v", err)
		}
		delPath := "/messages/" + strconvFormatInt(created.MessageID)

		unauthRec := httptest.NewRecorder()
		handler.ServeHTTP(unauthRec, httptest.NewRequest(http.MethodDelete, delPath, nil))
		if unauthRec.Code != http.StatusUnauthorized && unauthRec.Code != http.StatusForbidden {
			t.Errorf("unauth DELETE %s: got %d, want 401 or 403", delPath, unauthRec.Code)
		}

		authReq := httptest.NewRequest(http.MethodDelete, delPath, nil)
		authReq.Header.Set("X-Admin-Secret", testAdminSecret)
		authRec := httptest.NewRecorder()
		handler.ServeHTTP(authRec, authReq)
		if authRec.Code != http.StatusOK && authRec.Code != http.StatusNoContent {
			t.Errorf("admin DELETE %s: got %d, want 200 or 204", delPath, authRec.Code)
			return
		}

		listRec := httptest.NewRecorder()
		handler.ServeHTTP(listRec, httptest.NewRequest(http.MethodGet, "/messages", nil))
		var list struct {
			Messages []struct {
				MessageID int64 `json:"message_id"`
			} `json:"messages"`
		}
		if err := json.Unmarshal(listRec.Body.Bytes(), &list); err != nil {
			t.Fatalf("decode list: %v", err)
		}
		for _, m := range list.Messages {
			if m.MessageID == created.MessageID {
				t.Errorf("deleted message %d still returned by GET /messages", created.MessageID)
			}
		}
	})
}

func TestSecurityH3SingleClientCannotExhaustSSEPool(t *testing.T) {
	handler := newBaselineTestServer(t, nil, nil).routes()

	const conns = 10
	cancels := make([]context.CancelFunc, 0, conns)
	doneCh := make([]chan struct{}, 0, conns)
	recorders := make([]*sseRecorder, 0, conns)
	var wg sync.WaitGroup
	rejected := 0

	for i := range conns {
		ctx, cancel := context.WithCancel(context.Background())
		cancels = append(cancels, cancel)
		rec := newSSERecorder()
		recorders = append(recorders, rec)
		done := make(chan struct{})
		doneCh = append(doneCh, done)

		req := httptest.NewRequest(http.MethodGet, "/messages/stream", nil).WithContext(ctx)
		req.RemoteAddr = "198.51.100.99:" + strconvFormatInt(int64(10001+i))

		wg.Add(1)
		go func() {
			defer wg.Done()
			defer close(done)
			handler.ServeHTTP(rec, req)
		}()

		select {
		case <-rec.flushed:
		case <-done:
			if code := rec.StatusCode(); code == http.StatusTooManyRequests || code == http.StatusServiceUnavailable {
				rejected++
			}
		case <-time.After(time.Second):
			t.Errorf("SSE connection %d neither flushed nor returned", i+1)
		}
	}

	for _, cancel := range cancels {
		cancel()
	}
	wg.Wait()

	if rejected == 0 {
		t.Fatalf("all %d concurrent SSE connections from one IP were accepted; expected per-client cap to reject with 429 or 503", conns)
	}
}

func TestSecurityM2AdminLoginBruteForceThrottled(t *testing.T) {
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
	}, "", nil)
	handler := newBaselineTestServer(t, nil, auth).routes()

	var throttled bool
	for range 20 {
		req := httptest.NewRequest(http.MethodGet, "/music/login", nil)
		req.Header.Set("X-Admin-Secret", "wrong")
		req.RemoteAddr = "198.51.100.20:5000"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code == http.StatusTooManyRequests {
			throttled = true
			if rec.Header().Get("Retry-After") == "" {
				t.Errorf("expected Retry-After header on 429")
			}
			break
		}
	}
	if !throttled {
		t.Fatalf("20 wrong X-Admin-Secret guesses from one IP were not throttled (expected 429)")
	}
}

func TestSecurityM3SpotifyBrowserReauthFlowWorks(t *testing.T) {
	var saved []string
	tokenTransport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"application/json"}},
			Body:       io.NopCloser(strings.NewReader(`{"access_token":"at","expires_in":3600,"refresh_token":"rt-new"}`)),
		}, nil
	})
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
		HTTPClient:   &http.Client{Transport: tokenTransport},
	}, "", func(rt string) error {
		saved = append(saved, rt)
		return nil
	})
	handler := newBaselineTestServer(t, nil, auth).routes()

	form := url.Values{"secret": {testAdminSecret}}.Encode()
	req := httptest.NewRequest(http.MethodPost, "/music/login", strings.NewReader(form))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.RemoteAddr = "198.51.100.30:5000"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusFound && rec.Code != http.StatusSeeOther {
		t.Fatalf("POST /music/login got %d, want 302 or 303 (body: %s)", rec.Code, rec.Body.String())
	}
	loc, err := url.Parse(rec.Header().Get("Location"))
	if err != nil || loc.Host != "accounts.spotify.com" || loc.Path != "/authorize" {
		t.Fatalf("unexpected Location header %q (err=%v)", rec.Header().Get("Location"), err)
	}
	state := loc.Query().Get("state")
	var stateCookie *http.Cookie
	for _, c := range rec.Result().Cookies() {
		if c.Name == "spotify_oauth_state" {
			stateCookie = c
			break
		}
	}
	if stateCookie == nil || !stateCookie.HttpOnly || stateCookie.Value != state {
		t.Fatalf("missing or mismatched spotify_oauth_state cookie: %+v (state=%q)", stateCookie, state)
	}

	cbReq := httptest.NewRequest(http.MethodGet, "/music/callback?code=auth-code&state="+url.QueryEscape(state), nil)
	cbReq.AddCookie(stateCookie)
	cbRec := httptest.NewRecorder()
	handler.ServeHTTP(cbRec, cbReq)
	if cbRec.Code != http.StatusOK {
		t.Fatalf("GET /music/callback got %d, want 200 (body: %s)", cbRec.Code, cbRec.Body.String())
	}
	if len(saved) != 1 || saved[0] != "rt-new" {
		t.Fatalf("saved refresh tokens = %v, want [rt-new]", saved)
	}
}

func TestSecurityL1OAuthCallbackRedactsSecretsFromLogs(t *testing.T) {
	var logBuf syncBuffer
	origLogger := middleware.DefaultLogger
	middleware.DefaultLogger = middleware.RequestLogger(&middleware.DefaultLogFormatter{
		Logger:  log.New(&logBuf, "", 0),
		NoColor: true,
	})
	defer func() { middleware.DefaultLogger = origLogger }()

	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
	}, "", nil)
	srv := newBaselineTestServer(t, nil, auth)
	srv.logger = slog.New(slog.NewTextHandler(&logBuf, nil))
	handler := srv.routes()

	req := httptest.NewRequest(http.MethodGet, "/music/callback?code=SECRET_OAUTH_CODE_999&state=SECRET_OAUTH_STATE_888", nil)
	req.RemoteAddr = "198.51.100.40:5000"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	logged := logBuf.String()
	if strings.Contains(logged, "SECRET_OAUTH_CODE_999") || strings.Contains(logged, "SECRET_OAUTH_STATE_888") {
		t.Fatalf("OAuth secrets leaked in request log: %q", logged)
	}
	if !strings.Contains(logged, "/music/callback?[REDACTED]") {
		t.Fatalf("expected redacted callback path in request log, got: %q", logged)
	}
}

func TestIntegrationH1TrustedBFFForwardingAndH2KillSwitchAndCensor(t *testing.T) {
	srv := newBaselineTestServer(t, nil, nil)
	srv.cfg.BFFSharedSecret = "test-bff-shared-secret-0123456789abcdef"
	handler := srv.routes()

	// 12 distinct visitors through trusted BFF hop get independent buckets.
	for i := 1; i <= 12; i++ {
		req := httptest.NewRequest(http.MethodPost, "/messages", strings.NewReader(`{"message_body":"ok"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(httpx.HeaderBFFSecret, srv.cfg.BFFSharedSecret)
		req.Header.Set(httpx.HeaderClientIP, "203.0.113."+strconvFormatInt(int64(i)))
		req.RemoteAddr = "127.0.0.1:45000"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("trusted visitor %d got %d, want 201", i, rec.Code)
		}
	}

	// Default embedded censor masks profanity while leaving innocent words untouched.
	censorReq := httptest.NewRequest(http.MethodPost, "/messages", strings.NewReader(`{"message_body":"classic shit message"}`))
	censorReq.Header.Set("Content-Type", "application/json")
	censorReq.Header.Set(httpx.HeaderBFFSecret, srv.cfg.BFFSharedSecret)
	censorReq.Header.Set(httpx.HeaderClientIP, "203.0.113.200")
	censorRec := httptest.NewRecorder()
	handler.ServeHTTP(censorRec, censorReq)
	if censorRec.Code != http.StatusCreated {
		t.Fatalf("censor POST got %d, want 201", censorRec.Code)
	}
	var created struct {
		MessageBody string `json:"message_body"`
	}
	if err := json.Unmarshal(censorRec.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode censored message: %v", err)
	}
	if created.MessageBody != "classic **** message" {
		t.Fatalf("censored message_body = %q, want %q", created.MessageBody, "classic **** message")
	}

	// Kill switch disables POST (503) while GET stays open (200).
	srv.messageHandler.SetPostDisabled(true)
	killPost := httptest.NewRequest(http.MethodPost, "/messages", strings.NewReader(`{"message_body":"blocked"}`))
	killPost.Header.Set("Content-Type", "application/json")
	killPost.RemoteAddr = "198.51.100.77:5000"
	killRec := httptest.NewRecorder()
	handler.ServeHTTP(killRec, killPost)
	if killRec.Code != http.StatusServiceUnavailable {
		t.Fatalf("kill switch POST got %d, want 503", killRec.Code)
	}
	getRec := httptest.NewRecorder()
	handler.ServeHTTP(getRec, httptest.NewRequest(http.MethodGet, "/messages", nil))
	if getRec.Code != http.StatusOK {
		t.Fatalf("kill switch GET got %d, want 200", getRec.Code)
	}
}

func TestSecurityL4ConsistentJSONErrorResponses(t *testing.T) {
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
	}, "", nil)
	handler := newBaselineTestServer(t, nil, auth).routes()

	cases := []struct {
		name   string
		method string
		path   string
		body   string
		want   int
	}{
		{"music_login_403", http.MethodGet, "/music/login", "", http.StatusForbidden},
		{"music_callback_400", http.MethodGet, "/music/callback", "", http.StatusBadRequest},
		{"music_preview_404", http.MethodGet, "/music/tracks/nonexistent/preview", "", http.StatusNotFound},
		{"messages_empty_400", http.MethodPost, "/messages", `{"message_body":"   "}`, http.StatusBadRequest},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var bodyReader io.Reader
			if tc.body != "" {
				bodyReader = strings.NewReader(tc.body)
			}
			req := httptest.NewRequest(tc.method, tc.path, bodyReader)
			if tc.body != "" {
				req.Header.Set("Content-Type", "application/json")
			}
			req.RemoteAddr = "198.51.100.50:5000"
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)

			if rec.Code != tc.want {
				t.Errorf("status = %d, want %d", rec.Code, tc.want)
			}
			ct := rec.Header().Get("Content-Type")
			if !strings.HasPrefix(ct, "application/json") {
				t.Errorf("Content-Type = %q, want application/json (body: %q)", ct, rec.Body.String())
			}
			var payload struct {
				Error string `json:"error"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil || payload.Error == "" {
				t.Errorf("body = %q, want JSON object with non-empty \"error\" field", rec.Body.String())
			}
		})
	}
}

func TestSecurityL3ProductionStartupRejectsInsecureConfig(t *testing.T) {
	tmp := t.TempDir()
	binPath := filepath.Join(tmp, "server")

	buildCmd := exec.Command("go", "build", "-o", binPath, ".")
	if out, err := buildCmd.CombinedOutput(); err != nil {
		t.Fatalf("go build failed: %v\n%s", err, out)
	}

	runCtx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()

	cmd := exec.CommandContext(runCtx, binPath)
	cmd.Dir = tmp
	cmd.Env = append(os.Environ(),
		"APP_ENV=production",
		"ADDR=127.0.0.1:0",
		"DATABASE_PATH="+filepath.Join(tmp, "prod.db"),
		"MUSIC_LOGIN_SECRET=short",
		"SPOTIFY_REDIRECT_URI=http://127.0.0.1:8080/music/callback",
	)
	out, err := cmd.CombinedOutput()
	if runCtx.Err() == context.DeadlineExceeded {
		t.Fatalf("server kept running in APP_ENV=production with insecure config (short secret + http redirect URI); expected fast non-zero exit")
	}
	if err == nil {
		t.Fatalf("server exited 0 in APP_ENV=production with insecure config; output:\n%s", out)
	}
}
