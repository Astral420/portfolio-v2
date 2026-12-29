package tests

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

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
