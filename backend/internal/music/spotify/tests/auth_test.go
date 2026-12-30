package tests

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/httpx"
	"github.com/Astral420/portfolio-v2/internal/music/spotify"
	"github.com/go-chi/chi/v5"
)

const (
	stateCookieName = "spotify_oauth_state"
	spotifyTokenURL = "https://accounts.spotify.com/api/token"
	testLoginSecret = "top-secret"
)

type mockTokenResponse struct {
	AccessToken  string `json:"access_token"`
	ExpiresIn    int    `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
}

func newRouter(h *spotify.Handler) http.Handler {
	r := chi.NewRouter()
	r.Get("/music/now-playing", h.NowPlayingSSE)
	r.Route("/music", h.MusicRouter)
	return r
}

func TestLoginRequiresSecretAndSetsHttpOnlyStateCookie(t *testing.T) {
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
	}, "", nil)
	router := newRouter(spotify.NewHandler(nil, auth, nil, nil, testLoginSecret))

	// Missing secret must be rejected.
	unauthReq := httptest.NewRequest(http.MethodGet, "/music/login", nil)
	unauthRec := httptest.NewRecorder()
	router.ServeHTTP(unauthRec, unauthReq)
	if unauthRec.Code != http.StatusForbidden {
		t.Fatalf("missing secret status = %d, want 403", unauthRec.Code)
	}

	// Wrong secret must be rejected.
	wrongReq := httptest.NewRequest(http.MethodGet, "/music/login", nil)
	wrongReq.Header.Set("X-Admin-Secret", "wrong")
	wrongRec := httptest.NewRecorder()
	router.ServeHTTP(wrongRec, wrongReq)
	if wrongRec.Code != http.StatusForbidden {
		t.Fatalf("wrong secret status = %d, want 403", wrongRec.Code)
	}

	// Valid secret redirects and sets HttpOnly state cookie.
	req := httptest.NewRequest(http.MethodGet, "/music/login", nil)
	req.Header.Set("X-Admin-Secret", testLoginSecret)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusFound {
		t.Fatalf("status = %d, want %d", rec.Code, http.StatusFound)
	}

	cookies := rec.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookies count = %d, want 1", len(cookies))
	}
	c := cookies[0]
	if c.Name != stateCookieName || !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode {
		t.Fatalf("unexpected cookie attributes: %+v", c)
	}

	loc, err := url.Parse(rec.Header().Get("Location"))
	if err != nil {
		t.Fatalf("parse Location: %v", err)
	}
	if loc.Query().Get("state") != c.Value {
		t.Errorf("redirect state %q != cookie %q", loc.Query().Get("state"), c.Value)
	}
}

func TestCallbackAndTokenRefresh(t *testing.T) {
	calls := 0
	var nextRefreshResp mockTokenResponse

	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		calls++
		user, pass, ok := r.BasicAuth()
		if !ok || user != "cid" || pass != "csec" {
			t.Errorf("bad basic auth: ok=%v user=%q", ok, user)
		}
		if r.URL.String() != spotifyTokenURL {
			t.Errorf("url = %q, want %q", r.URL.String(), spotifyTokenURL)
		}
		if err := r.ParseForm(); err != nil {
			t.Fatalf("parse form: %v", err)
		}

		var resp mockTokenResponse
		switch r.FormValue("grant_type") {
		case "authorization_code":
			resp = mockTokenResponse{
				AccessToken:  "access-1",
				ExpiresIn:    3600,
				RefreshToken: "refresh-1",
			}
		case "refresh_token":
			resp = nextRefreshResp
		default:
			t.Errorf("unexpected grant_type %q", r.FormValue("grant_type"))
		}

		body, err := json.Marshal(resp)
		if err != nil {
			t.Fatalf("marshal response: %v", err)
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"application/json"}},
			Body:       io.NopCloser(strings.NewReader(string(body))),
		}, nil
	})

	var saved []string
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "http://127.0.0.1:8080/music/callback",
		Scopes:       []string{"user-read-recently-played"},
		HTTPClient:   &http.Client{Transport: transport},
	}, "", func(rt string) error {
		saved = append(saved, rt)
		return nil
	})
	router := newRouter(spotify.NewHandler(nil, auth, nil, nil, testLoginSecret))

	// Invalid state must be rejected.
	badReq := httptest.NewRequest(http.MethodGet, "/music/callback?code=abc&state=wrong", nil)
	badReq.AddCookie(&http.Cookie{Name: stateCookieName, Value: "expected"})
	badRec := httptest.NewRecorder()
	router.ServeHTTP(badRec, badReq)
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("bad state status = %d, want 400", badRec.Code)
	}

	// Valid callback exchanges code, persists refresh token, and clears cookie.
	req := httptest.NewRequest(http.MethodGet, "/music/callback?code=abc&state=expected", nil)
	req.AddCookie(&http.Cookie{Name: stateCookieName, Value: "expected"})
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("callback status = %d, want 200", rec.Code)
	}
	if got := rec.Result().Cookies(); len(got) != 1 || got[0].MaxAge != -1 {
		t.Fatalf("expected cleared state cookie, got %+v", got)
	}
	if len(saved) != 1 || saved[0] != "refresh-1" {
		t.Fatalf("saved refresh tokens = %v, want [refresh-1]", saved)
	}

	// Cached access token returned without calling token endpoint.
	tok, err := auth.Token(context.Background())
	if err != nil || tok != "access-1" || calls != 1 {
		t.Fatalf("cached Token = (%q, %v) calls=%d, want (access-1, nil) calls=1", tok, err, calls)
	}

	// Fresh Auth with a short-lived token verifies refresh and rotation persistence.
	var rotated []string
	refreshAuth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "http://127.0.0.1:8080/music/callback",
		Scopes:       []string{"user-read-recently-played"},
		HTTPClient:   &http.Client{Transport: transport},
	}, "refresh-1", func(rt string) error {
		rotated = append(rotated, rt)
		return nil
	})

	calls = 0
	nextRefreshResp = mockTokenResponse{
		AccessToken:  "access-2",
		ExpiresIn:    1, // inside 60s expiry buffer so next call refreshes
		RefreshToken: "refresh-2",
	}
	tok, err = refreshAuth.Token(context.Background())
	if err != nil || tok != "access-2" || calls != 1 {
		t.Fatalf("first refresh Token = (%q, %v) calls=%d, want (access-2, nil) calls=1", tok, err, calls)
	}
	if len(rotated) != 1 || rotated[0] != "refresh-2" {
		t.Fatalf("rotated refresh tokens = %v, want [refresh-2]", rotated)
	}

	nextRefreshResp = mockTokenResponse{
		AccessToken: "access-3",
		ExpiresIn:   3600,
	}
	tok, err = refreshAuth.Token(context.Background())
	if err != nil || tok != "access-3" || calls != 2 {
		t.Fatalf("second refresh Token = (%q, %v) calls=%d, want (access-3, nil) calls=2", tok, err, calls)
	}
	if len(rotated) != 1 {
		t.Fatalf("expected no rotation save when refresh_token omitted, got %v", rotated)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}

func TestTokenConcurrentRefreshAndNonBlockingHasRefreshToken(t *testing.T) {
	var calls atomic.Int32
	started := make(chan struct{}, 1)
	release := make(chan struct{})

	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		if calls.Add(1) == 1 {
			started <- struct{}{}
			<-release
		}
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"application/json"}},
			Body:       io.NopCloser(strings.NewReader(`{"access_token":"fresh-tok","expires_in":3600}`)),
		}, nil
	})

	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "http://127.0.0.1:8080/music/callback",
		HTTPClient:   &http.Client{Transport: transport},
	}, "rt-1", nil)

	const callers = 5
	var wg sync.WaitGroup
	errs := make(chan error, callers)
	for range callers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			tok, err := auth.Token(context.Background())
			if err != nil {
				errs <- err
				return
			}
			if tok != "fresh-tok" {
				errs <- io.ErrUnexpectedEOF
			}
		}()
	}

	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for refresh request")
	}

	// HasRefreshToken must not block while refresh HTTP I/O is in flight.
	hasRT := make(chan bool, 1)
	go func() { hasRT <- auth.HasRefreshToken() }()
	select {
	case ok := <-hasRT:
		if !ok {
			t.Fatal("expected HasRefreshToken() to be true")
		}
	case <-time.After(200 * time.Millisecond):
		t.Fatal("HasRefreshToken blocked during token refresh")
	}

	close(release)
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent Token error: %v", err)
	}
	if got := calls.Load(); got != 1 {
		t.Fatalf("expected 1 upstream refresh call via singleflight, got %d", got)
	}
}

func assertJSONError(t *testing.T, rec *httptest.ResponseRecorder, wantStatus int) {
	t.Helper()
	if rec.Code != wantStatus {
		t.Fatalf("status = %d, want %d; body = %s", rec.Code, wantStatus, rec.Body.String())
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
	var payload struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode JSON error body %q: %v", rec.Body.String(), err)
	}
	if payload.Error == "" {
		t.Fatalf("expected non-empty error message in JSON body %q", rec.Body.String())
	}
}

func TestLoginRateLimitGetAndPost(t *testing.T) {
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
	}, "", nil)

	// GET /music/login: 5 requests allowed, 6th throttled with 429 JSON and Retry-After.
	getRouter := newRouter(spotify.NewHandler(nil, auth, nil, nil, testLoginSecret))
	for i := range 5 {
		req := httptest.NewRequest(http.MethodGet, "/music/login", nil)
		req.RemoteAddr = "198.51.100.10:1234"
		req.Header.Set("X-Admin-Secret", "wrong")
		rec := httptest.NewRecorder()
		getRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("GET attempt %d status = %d, want 403", i+1, rec.Code)
		}
	}
	getLimitedReq := httptest.NewRequest(http.MethodGet, "/music/login", nil)
	getLimitedReq.RemoteAddr = "198.51.100.10:1234"
	getLimitedReq.Header.Set("X-Admin-Secret", "wrong")
	getLimitedRec := httptest.NewRecorder()
	getRouter.ServeHTTP(getLimitedRec, getLimitedReq)
	assertJSONError(t, getLimitedRec, http.StatusTooManyRequests)
	if getLimitedRec.Header().Get("Retry-After") == "" {
		t.Fatalf("expected Retry-After header on throttled GET /music/login")
	}

	// POST /music/login: 5 requests allowed, 6th throttled with 429 JSON and Retry-After.
	postRouter := newRouter(spotify.NewHandler(nil, auth, nil, nil, testLoginSecret))
	for i := range 5 {
		form := url.Values{"secret": {"wrong"}}.Encode()
		req := httptest.NewRequest(http.MethodPost, "/music/login", strings.NewReader(form))
		req.RemoteAddr = "198.51.100.20:1234"
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		rec := httptest.NewRecorder()
		postRouter.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("POST attempt %d status = %d, want 403", i+1, rec.Code)
		}
	}
	form := url.Values{"secret": {"wrong"}}.Encode()
	postLimitedReq := httptest.NewRequest(http.MethodPost, "/music/login", strings.NewReader(form))
	postLimitedReq.RemoteAddr = "198.51.100.20:1234"
	postLimitedReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	postLimitedRec := httptest.NewRecorder()
	postRouter.ServeHTTP(postLimitedRec, postLimitedReq)
	assertJSONError(t, postLimitedRec, http.StatusTooManyRequests)
	if postLimitedRec.Header().Get("Retry-After") == "" {
		t.Fatalf("expected Retry-After header on throttled POST /music/login")
	}

	// Setting nil login limiter must remain safe.
	nilLimHandler := spotify.NewHandler(nil, auth, nil, nil, testLoginSecret)
	nilLimHandler.SetLoginLimiter(nil)
	nilLimRouter := newRouter(nilLimHandler)
	req := httptest.NewRequest(http.MethodGet, "/music/login", nil)
	rec := httptest.NewRecorder()
	nilLimRouter.ServeHTTP(rec, req)
	assertJSONError(t, rec, http.StatusForbidden)
}

func TestBrowserLoginFormPostAndCallbackFlow(t *testing.T) {
	transport := roundTripFunc(func(r *http.Request) (*http.Response, error) {
		body := `{"access_token":"access-browser","expires_in":3600,"refresh_token":"refresh-browser"}`
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     http.Header{"Content-Type": {"application/json"}},
			Body:       io.NopCloser(strings.NewReader(body)),
		}, nil
	})

	var saved []string
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
		HTTPClient:   &http.Client{Transport: transport},
	}, "", func(rt string) error {
		saved = append(saved, rt)
		return nil
	})
	router := newRouter(spotify.NewHandler(nil, auth, nil, nil, testLoginSecret))

	// GET /music/login with Accept: text/html returns self-contained password form.
	formReq := httptest.NewRequest(http.MethodGet, "/music/login", nil)
	formReq.Header.Set("Accept", "text/html,application/xhtml+xml")
	formRec := httptest.NewRecorder()
	router.ServeHTTP(formRec, formReq)
	if formRec.Code != http.StatusOK {
		t.Fatalf("HTML form status = %d, want 200", formRec.Code)
	}
	if got := formRec.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	if got := formRec.Header().Get("Content-Type"); !strings.HasPrefix(got, "text/html") {
		t.Errorf("Content-Type = %q, want text/html", got)
	}
	if got := formRec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Errorf("X-Content-Type-Options = %q, want nosniff", got)
	}
	htmlBody := formRec.Body.String()
	for _, want := range []string{`action="/music/login"`, `method="post"`, `type="password"`, `name="secret"`, `required`, `autocomplete="off"`, `autofocus`} {
		if !strings.Contains(htmlBody, want) {
			t.Errorf("HTML form missing %q: %s", want, htmlBody)
		}
	}

	// Oversized POST body returns 413 JSON.
	bigBody := "secret=" + strings.Repeat("a", 5000)
	bigReq := httptest.NewRequest(http.MethodPost, "/music/login", strings.NewReader(bigBody))
	bigReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	bigRec := httptest.NewRecorder()
	router.ServeHTTP(bigRec, bigReq)
	assertJSONError(t, bigRec, http.StatusRequestEntityTooLarge)

	// POST /music/login with valid secret returns 303 and sets HttpOnly/SameSite=Lax cookie.
	postBody := url.Values{"secret": {testLoginSecret}}.Encode()
	postReq := httptest.NewRequest(http.MethodPost, "/music/login", strings.NewReader(postBody))
	postReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	postRec := httptest.NewRecorder()
	router.ServeHTTP(postRec, postReq)
	if postRec.Code != http.StatusSeeOther {
		t.Fatalf("POST login status = %d, want 303; body = %s", postRec.Code, postRec.Body.String())
	}
	cookies := postRec.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("cookies count = %d, want 1", len(cookies))
	}
	c := cookies[0]
	if c.Name != stateCookieName || !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteLaxMode {
		t.Fatalf("unexpected cookie attributes: %+v", c)
	}
	loc, err := url.Parse(postRec.Header().Get("Location"))
	if err != nil {
		t.Fatalf("parse Location: %v", err)
	}
	if !strings.HasPrefix(loc.String(), "https://accounts.spotify.com/authorize") {
		t.Fatalf("unexpected redirect target: %s", loc.String())
	}
	if loc.Query().Get("state") != c.Value {
		t.Fatalf("redirect state %q != cookie %q", loc.Query().Get("state"), c.Value)
	}

	// GET /music/callback with that cookie exchanges code and saves refresh token.
	cbReq := httptest.NewRequest(http.MethodGet, "/music/callback?code=browser-code&state="+url.QueryEscape(c.Value), nil)
	cbReq.AddCookie(c)
	cbRec := httptest.NewRecorder()
	router.ServeHTTP(cbRec, cbReq)
	if cbRec.Code != http.StatusOK {
		t.Fatalf("callback status = %d, want 200; body = %s", cbRec.Code, cbRec.Body.String())
	}
	if len(saved) != 1 || saved[0] != "refresh-browser" {
		t.Fatalf("saved refresh tokens = %v, want [refresh-browser]", saved)
	}

	// POST /music/login falls back to X-Admin-Secret header when form secret is empty.
	hdrReq := httptest.NewRequest(http.MethodPost, "/music/login", nil)
	hdrReq.Header.Set("X-Admin-Secret", testLoginSecret)
	hdrRec := httptest.NewRecorder()
	router.ServeHTTP(hdrRec, hdrReq)
	if hdrRec.Code != http.StatusSeeOther {
		t.Fatalf("POST header fallback status = %d, want 303", hdrRec.Code)
	}
}

type readySSERecorder struct {
	*sseRecorder
	once  sync.Once
	ready chan struct{}
}

func newReadySSERecorder() *readySSERecorder {
	return &readySSERecorder{
		sseRecorder: newSSERecorder(),
		ready:       make(chan struct{}),
	}
}

func (r *readySSERecorder) Header() http.Header {
	r.once.Do(func() { close(r.ready) })
	return r.sseRecorder.Header()
}

func TestSSEPerClientCapAndMaxLifetime(t *testing.T) {
	h := spotify.NewHandler(nil, nil, nil, nil, testLoginSecret)
	h.SetSSEGuard(httpx.NewSSEGuardWithPerClient(10, 1))
	h.SetMaxSSELifetime(300 * time.Millisecond)

	// Hold one connection from client A.
	ctxA, cancelA := context.WithCancel(context.Background())
	defer cancelA()
	reqA := httptest.NewRequest(http.MethodGet, "/music/now-playing", nil).WithContext(ctxA)
	reqA.RemoteAddr = "203.0.113.1:1000"
	recA := newReadySSERecorder()
	doneA := make(chan struct{})
	go func() {
		defer close(doneA)
		h.NowPlayingSSE(recA, reqA)
	}()

	select {
	case <-recA.ready:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for client A SSE connection to start")
	}

	// Second connection from the same IP must be rejected with 429 JSON and Retry-After.
	checkReq := httptest.NewRequest(http.MethodGet, "/music/now-playing", nil)
	checkReq.RemoteAddr = "203.0.113.1:1001"
	checkRec := httptest.NewRecorder()
	h.NowPlayingSSE(checkRec, checkReq)
	assertJSONError(t, checkRec, http.StatusTooManyRequests)
	if checkRec.Header().Get("Retry-After") == "" {
		t.Fatalf("expected Retry-After header on per-client SSE 429")
	}

	// Distinct client IP must connect with 200 and auto-close at max lifetime.
	ctxB, cancelB := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelB()
	reqB := httptest.NewRequest(http.MethodGet, "/music/now-playing", nil).WithContext(ctxB)
	reqB.RemoteAddr = "203.0.113.2:2000"
	recB := httptest.NewRecorder()
	start := time.Now()
	h.NowPlayingSSE(recB, reqB)
	elapsed := time.Since(start)
	if recB.Code != http.StatusOK {
		t.Fatalf("distinct client status = %d, want 200", recB.Code)
	}
	if got := recB.Header().Get("Content-Type"); got != "text/event-stream" {
		t.Fatalf("distinct client Content-Type = %q, want text/event-stream", got)
	}
	if elapsed < 200*time.Millisecond || elapsed >= 1500*time.Millisecond {
		t.Fatalf("expected SSE stream to close at ~300ms max lifetime, took %s", elapsed)
	}

	cancelA()
	<-doneA
}

func TestJSONErrorsAndNilAuthCallbackGuard(t *testing.T) {
	ctx := context.Background()
	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()
	queries := database.New(db)

	// Nil auth handler: callback must return 503 JSON instead of panicking.
	nilAuthRouter := newRouter(spotify.NewHandler(queries, nil, nil, nil, testLoginSecret))

	loginRec := httptest.NewRecorder()
	nilAuthRouter.ServeHTTP(loginRec, httptest.NewRequest(http.MethodGet, "/music/login", nil))
	assertJSONError(t, loginRec, http.StatusForbidden)

	cbNilRec := httptest.NewRecorder()
	nilAuthRouter.ServeHTTP(cbNilRec, httptest.NewRequest(http.MethodGet, "/music/callback?code=abc&state=xyz", nil))
	assertJSONError(t, cbNilRec, http.StatusServiceUnavailable)

	previewRec := httptest.NewRecorder()
	nilAuthRouter.ServeHTTP(previewRec, httptest.NewRequest(http.MethodGet, "/music/tracks/missing/preview", nil))
	assertJSONError(t, previewRec, http.StatusNotFound)

	// Configured auth handler: invalid callback state returns 400 JSON.
	auth := spotify.NewAuth(spotify.AuthConfig{
		ClientID:     "cid",
		ClientSecret: "csec",
		RedirectURI:  "https://example.com/music/callback",
		Scopes:       []string{"user-read-recently-played"},
	}, "", nil)
	router := newRouter(spotify.NewHandler(queries, auth, nil, nil, testLoginSecret))
	cbRec := httptest.NewRecorder()
	router.ServeHTTP(cbRec, httptest.NewRequest(http.MethodGet, "/music/callback?code=abc&state=wrong", nil))
	assertJSONError(t, cbRec, http.StatusBadRequest)
}
