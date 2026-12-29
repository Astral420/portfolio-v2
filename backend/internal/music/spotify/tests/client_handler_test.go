package tests

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/music/spotify"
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
		flushed: make(chan struct{}, 1),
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

type staticToken string

func (s staticToken) Token(context.Context) (string, error) {
	return string(s), nil
}

type fakePreview struct {
	url   string
	calls int
}

func (f *fakePreview) PreviewURL(context.Context, string, string, string) (string, error) {
	f.calls++
	return f.url, nil
}

func TestSyncEndpointsAndPreviewCache(t *testing.T) {
	ctx := context.Background()
	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()
	queries := database.New(db)

	spotifyClient := spotify.NewClient(staticToken("tok"), &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			if got := r.Header.Get("Authorization"); got != "Bearer tok" {
				t.Errorf("Authorization = %q, want Bearer tok", got)
			}
			var body string
			status := http.StatusOK
			switch r.URL.Path {
			case "/v1/me/player/recently-played":
				body = `{
					"items": [{
						"played_at": "2026-12-27T10:00:00Z",
						"track": {
							"id": "t1",
							"name": "Slow Coast",
							"external_urls": {"spotify": "https://open.spotify.com/track/t1"},
							"external_ids": {"isrc": "US1234567890"},
							"artists": [{"id": "ar1", "name": "Marina Motel", "external_urls": {"spotify": "https://open.spotify.com/artist/ar1"}}],
							"album": {"id": "al1", "name": "Harbor Tapes", "images": [{"url": "https://img/al1.jpg"}], "external_urls": {"spotify": "https://open.spotify.com/album/al1"}}
						}
					}]
				}`
			case "/v1/artists":
				body = `{"artists":[{"id":"ar1","images":[{"url":"https://img/ar1.jpg"}]}]}`
			case "/v1/me/player/currently-playing":
				body = `{
					"is_playing": true,
					"progress_ms": 12000,
					"item": {
						"id": "t1",
						"name": "Slow Coast",
						"duration_ms": 200000,
						"external_urls": {"spotify": "https://open.spotify.com/track/t1"},
						"artists": [{"id": "ar1", "name": "Marina Motel"}],
						"album": {"id": "al1", "name": "Harbor Tapes", "images": [{"url": "https://img/al1.jpg"}]}
					}
				}`
			default:
				t.Errorf("unexpected path %q", r.URL.Path)
			}
			return &http.Response{
				StatusCode: status,
				Header:     http.Header{"Content-Type": {"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	})

	if err := spotify.SyncRecentlyPlayed(ctx, db, queries, spotifyClient); err != nil {
		t.Fatalf("SyncRecentlyPlayed: %v", err)
	}

	preview := &fakePreview{url: "https://cdns-preview.example/t1.mp3"}
	h := spotify.NewHandler(queries, nil, spotifyClient, preview, testLoginSecret)
	router := newRouter(h)

	for _, path := range []string{"/music/recent", "/music/albums", "/music/artists"} {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d, body = %s", path, rec.Code, rec.Body.String())
		}
		if !strings.Contains(rec.Body.String(), "Marina Motel") {
			t.Errorf("GET %s missing expected data: %s", path, rec.Body.String())
		}
	}

	// First preview call hits Deezer and caches; second call reuses SQLite cache.
	for i := 0; i < 2; i++ {
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/music/tracks/t1/preview", nil))
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "t1.mp3") {
			t.Fatalf("preview call %d = (%d, %s)", i+1, rec.Code, rec.Body.String())
		}
	}
	if preview.calls != 1 {
		t.Fatalf("expected 1 Deezer fetch due to caching, got %d", preview.calls)
	}

	// SSE streams initial now-playing event.
	sseCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	sseReq := httptest.NewRequest(http.MethodGet, "/music/now-playing", nil).WithContext(sseCtx)
	sseRec := newSSERecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		router.ServeHTTP(sseRec, sseReq)
	}()

	select {
	case <-sseRec.flushed:
	case <-time.After(time.Second):
	}
	cancel()
	<-done

	if got := sseRec.Header().Get("Content-Type"); got != "text/event-stream" {
		t.Errorf("SSE Content-Type = %q, want text/event-stream", got)
	}
	if body := sseRec.BodyString(); !strings.Contains(body, "event: now-playing") ||
		!strings.Contains(body, `"name":"Slow Coast"`) ||
		!strings.Contains(body, `"preview_url":"https://cdns-preview.example/t1.mp3"`) {
		t.Errorf("SSE body missing track or cached preview payload: %q", body)
	}
	if preview.calls != 1 {
		t.Errorf("expected SSE to reuse SQLite cached preview (1 call), got %d", preview.calls)
	}
}

func TestNowPlayingAsyncPreviewForUncachedTrack(t *testing.T) {
	var gotISRC string
	spotifyClient := spotify.NewClient(staticToken("tok"), &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			body := `{
				"is_playing": true,
				"progress_ms": 5000,
				"item": {
					"id": "brand-new",
					"name": "Night Bus",
					"duration_ms": 180000,
					"external_urls": {"spotify": "https://open.spotify.com/track/brand-new"},
					"external_ids": {"isrc": "USNEW9999999"},
					"artists": [{"id": "ar2", "name": "Vesper Lines"}],
					"album": {"id": "al2", "name": "Night Bus", "images": [{"url": "https://img/al2.jpg"}]}
				}
			}`
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": {"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	})

	var mu sync.Mutex
	preview := &capturingPreview{
		fn: func(isrc, name, artist string) string {
			mu.Lock()
			gotISRC = isrc
			mu.Unlock()
			return "https://cdns-preview.example/new.mp3"
		},
	}

	h := spotify.NewHandler(nil, nil, spotifyClient, preview, testLoginSecret)
	router := newRouter(h)

	sseCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	sseReq := httptest.NewRequest(http.MethodGet, "/music/now-playing", nil).WithContext(sseCtx)
	sseRec := newSSERecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		router.ServeHTTP(sseRec, sseReq)
	}()

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if strings.Contains(sseRec.BodyString(), `"preview_url":"https://cdns-preview.example/new.mp3"`) {
			break
		}
		select {
		case <-sseRec.flushed:
		case <-time.After(15 * time.Millisecond):
		}
	}
	cancel()
	<-done

	mu.Lock()
	isrc := gotISRC
	mu.Unlock()
	if isrc != "USNEW9999999" {
		t.Errorf("Deezer lookup ISRC = %q, want USNEW9999999", isrc)
	}
	if body := sseRec.BodyString(); !strings.Contains(body, `"preview_url":"https://cdns-preview.example/new.mp3"`) {
		t.Errorf("SSE body missing async preview_url: %q", body)
	}
}

type capturingPreview struct {
	fn func(isrc, name, artist string) string
}

func (c *capturingPreview) PreviewURL(_ context.Context, isrc, name, artist string) (string, error) {
	return c.fn(isrc, name, artist), nil
}

func TestRefreshPreviewsBackfillsNewAndSkipsRecentMisses(t *testing.T) {
	ctx := context.Background()
	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()
	queries := database.New(db)

	for _, id := range []string{"hit", "miss"} {
		if err := queries.UpsertTrack(ctx, database.UpsertTrackParams{
			TrackID:    id,
			Name:       "Track " + id,
			ArtistName: "Artist",
			SpotifyUrl: "https://open.spotify.com/track/" + id,
		}); err != nil {
			t.Fatalf("upsert %s: %v", id, err)
		}
	}

	calls := make(map[string]int)
	fetcher := &capturingPreview{
		fn: func(_, name, _ string) string {
			calls[name]++
			if name == "Track hit" {
				return "https://cdns-preview.example/hit.mp3"
			}
			return ""
		},
	}

	if err := spotify.RefreshPreviews(ctx, db, queries, fetcher); err != nil {
		t.Fatalf("first RefreshPreviews: %v", err)
	}
	if calls["Track hit"] != 1 || calls["Track miss"] != 1 {
		t.Fatalf("first run calls = %v, want 1 each", calls)
	}

	hit, err := queries.GetTrack(ctx, "hit")
	if err != nil || !hit.PreviewUrl.Valid || hit.PreviewUrl.String != "https://cdns-preview.example/hit.mp3" {
		t.Fatalf("hit track preview = %+v, err=%v", hit, err)
	}

	// Second immediate run must skip both: hit (15m fallback TTL) and miss (24h retry TTL).
	if err := spotify.RefreshPreviews(ctx, db, queries, fetcher); err != nil {
		t.Fatalf("second RefreshPreviews: %v", err)
	}
	if calls["Track hit"] != 1 || calls["Track miss"] != 1 {
		t.Fatalf("second run calls = %v, want still 1 each", calls)
	}
}

func TestSignedDeezerExpiryAndRecentDeduplication(t *testing.T) {
	ctx := context.Background()
	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()
	queries := database.New(db)

	if err := queries.UpsertArtist(ctx, database.UpsertArtistParams{
		ArtistID: "ar1", Name: "Brent Faiyaz", SpotifyUrl: "https://open.spotify.com/artist/ar1",
	}); err != nil {
		t.Fatalf("upsert artist: %v", err)
	}
	if err := queries.UpsertAlbum(ctx, database.UpsertAlbumParams{
		AlbumID: "al1", Name: "Sonder Son", ArtistName: "Brent Faiyaz",
	}); err != nil {
		t.Fatalf("upsert album: %v", err)
	}
	if err := queries.UpsertTrack(ctx, database.UpsertTrackParams{
		TrackID: "t1", AlbumID: sqlNull("al1"), ArtistID: sqlNull("ar1"),
		Name: "Stay Down", ArtistName: "Brent Faiyaz", SpotifyUrl: "https://open.spotify.com/track/t1",
	}); err != nil {
		t.Fatalf("upsert track: %v", err)
	}
	for _, ts := range []int64{1000, 2000} {
		if err := queries.InsertPlay(ctx, database.InsertPlayParams{PlayedAt: ts, TrackID: "t1"}); err != nil {
			t.Fatalf("insert play %d: %v", ts, err)
		}
	}

	// Same track played twice must appear once with the latest played_at.
	recent, err := queries.ListRecentlyPlayed(ctx, 10)
	if err != nil {
		t.Fatalf("ListRecentlyPlayed: %v", err)
	}
	if len(recent) != 1 || recent[0].PlayedAt != 2000 {
		t.Fatalf("ListRecentlyPlayed = %+v, want single row with played_at=2000", recent)
	}

	// Signed Deezer URL expiry must use hdnea=exp minus 60s buffer, and expired URLs must refresh.
	pastExp := time.Now().Add(-time.Minute).Unix()
	futureExp := time.Now().Add(15 * time.Minute).Unix()
	signedURL := func(exp int64) string {
		return fmt.Sprintf("https://cdnt-preview.dzcdn.net/api/1/1/a.mp3?hdnea=exp=%d~acl=/api/*~hmac=abc", exp)
	}

	seq := []string{signedURL(pastExp), signedURL(futureExp)}
	idx := 0
	fetcher := &capturingPreview{
		fn: func(_, _, _ string) string {
			u := seq[idx]
			idx++
			return u
		},
	}

	router := newRouter(spotify.NewHandler(queries, nil, nil, fetcher, testLoginSecret))

	// First call gets an already-expired signed URL; expires_at is stored as pastExp - 60.
	rec1 := httptest.NewRecorder()
	router.ServeHTTP(rec1, httptest.NewRequest(http.MethodGet, "/music/tracks/t1/preview", nil))
	if rec1.Code != http.StatusOK {
		t.Fatalf("first preview status = %d, body = %s", rec1.Code, rec1.Body.String())
	}
	tr, err := queries.GetTrack(ctx, "t1")
	if err != nil {
		t.Fatalf("GetTrack: %v", err)
	}
	if tr.ExpiresAt != pastExp-60 {
		t.Fatalf("stored expires_at = %d, want %d (hdnea exp - 60)", tr.ExpiresAt, pastExp-60)
	}

	// Second call must re-fetch because expires_at <= now, then store futureExp - 60.
	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/music/tracks/t1/preview", nil))
	if rec2.Code != http.StatusOK {
		t.Fatalf("second preview status = %d, body = %s", rec2.Code, rec2.Body.String())
	}
	if idx != 2 {
		t.Fatalf("expected second fetch for expired signed URL, got %d calls", idx)
	}
	tr, err = queries.GetTrack(ctx, "t1")
	if err != nil {
		t.Fatalf("GetTrack after refresh: %v", err)
	}
	if tr.ExpiresAt != futureExp-60 {
		t.Fatalf("refreshed expires_at = %d, want %d", tr.ExpiresAt, futureExp-60)
	}

	// Third call must reuse the cached valid signed URL without hitting Deezer.
	rec3 := httptest.NewRecorder()
	router.ServeHTTP(rec3, httptest.NewRequest(http.MethodGet, "/music/tracks/t1/preview", nil))
	if rec3.Code != http.StatusOK || idx != 2 {
		t.Fatalf("third preview = (%d, calls=%d), want (200, calls=2)", rec3.Code, idx)
	}
}

func sqlNull(s string) sql.NullString {
	return sql.NullString{String: s, Valid: s != ""}
}

type failingPreview struct {
	calls int
}

func (f *failingPreview) PreviewURL(context.Context, string, string, string) (string, error) {
	f.calls++
	return "", errors.New("deezer unavailable")
}

func TestRefreshPreviewsDrainsBeyondBatchSizeAndStopsOnOutage(t *testing.T) {
	ctx := context.Background()
	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()
	queries := database.New(db)

	const total = 105
	for i := 0; i < total; i++ {
		id := fmt.Sprintf("t-%03d", i)
		if err := queries.UpsertTrack(ctx, database.UpsertTrackParams{
			TrackID:    id,
			Name:       "Track " + id,
			ArtistName: "Artist",
			SpotifyUrl: "https://open.spotify.com/track/" + id,
		}); err != nil {
			t.Fatalf("upsert %s: %v", id, err)
		}
	}

	// Outage on a full batch must stop after 1 batch instead of spinning forever.
	outage := &failingPreview{}
	if err := spotify.RefreshPreviews(ctx, db, queries, outage); err != nil {
		t.Fatalf("outage RefreshPreviews: %v", err)
	}
	if outage.calls != 100 {
		t.Fatalf("outage calls = %d, want 100", outage.calls)
	}

	// Healthy fetcher must drain all 105 tracks across two batches.
	okCalls := 0
	fetcher := &capturingPreview{
		fn: func(_, name, _ string) string {
			okCalls++
			return "https://cdns-preview.example/" + name + ".mp3"
		},
	}
	if err := spotify.RefreshPreviews(ctx, db, queries, fetcher); err != nil {
		t.Fatalf("drain RefreshPreviews: %v", err)
	}
	if okCalls != total {
		t.Fatalf("drained %d tracks, want %d", okCalls, total)
	}
}

func TestClientRateLimitError(t *testing.T) {
	cases := []struct {
		name       string
		retryAfter string
		want       time.Duration
	}{
		{name: "header seconds", retryAfter: "45", want: 45 * time.Second},
		{name: "missing header defaults to 30s", retryAfter: "", want: 30 * time.Second},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			client := spotify.NewClient(staticToken("tok"), &http.Client{
				Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
					hdr := make(http.Header)
					if tc.retryAfter != "" {
						hdr.Set("Retry-After", tc.retryAfter)
					}
					return &http.Response{
						StatusCode: http.StatusTooManyRequests,
						Header:     hdr,
						Body:       io.NopCloser(strings.NewReader("")),
					}, nil
				}),
			})

			_, err := client.RecentlyPlayed(context.Background(), 10)
			var rl *spotify.RateLimitError
			if !errors.As(err, &rl) {
				t.Fatalf("err = %v, want *RateLimitError", err)
			}
			if rl.RetryAfter != tc.want {
				t.Errorf("RetryAfter = %s, want %s", rl.RetryAfter, tc.want)
			}
		})
	}
}

type blockingPreview struct {
	calls   atomic.Int32
	started chan struct{}
	release chan struct{}
	url     string
}

func (b *blockingPreview) PreviewURL(context.Context, string, string, string) (string, error) {
	if b.calls.Add(1) == 1 && b.started != nil {
		select {
		case b.started <- struct{}{}:
		default:
		}
	}
	if b.release != nil {
		<-b.release
	}
	return b.url, nil
}

func TestPreviewSingleflightDeduplicatesConcurrentRequests(t *testing.T) {
	ctx := context.Background()
	db, err := database.Open(ctx, filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()
	q := database.New(db)

	if err := q.UpsertArtist(ctx, database.UpsertArtistParams{ArtistID: "ar1", Name: "Artist", SpotifyUrl: "https://sp/ar1"}); err != nil {
		t.Fatal(err)
	}
	if err := q.UpsertAlbum(ctx, database.UpsertAlbumParams{AlbumID: "al1", Name: "Album", ArtistName: "Artist"}); err != nil {
		t.Fatal(err)
	}
	if err := q.UpsertTrack(ctx, database.UpsertTrackParams{TrackID: "t1", AlbumID: sql.NullString{String: "al1", Valid: true}, ArtistID: sql.NullString{String: "ar1", Valid: true}, Name: "Song", ArtistName: "Artist", SpotifyUrl: "https://sp/t1"}); err != nil {
		t.Fatal(err)
	}

	fetcher := &blockingPreview{
		started: make(chan struct{}, 1),
		release: make(chan struct{}),
		url:     "https://cdns.example/t1.mp3?hdnea=exp=" + fmt.Sprint(time.Now().Add(time.Hour).Unix()),
	}
	router := newRouter(spotify.NewHandler(q, nil, nil, fetcher, testLoginSecret))

	const n = 5
	var wg sync.WaitGroup
	codes := make(chan int, n)
	for range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/music/tracks/t1/preview", nil))
			codes <- rec.Code
		}()
	}

	select {
	case <-fetcher.started:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for preview fetch")
	}
	close(fetcher.release)
	wg.Wait()
	close(codes)

	for code := range codes {
		if code != http.StatusOK {
			t.Fatalf("status = %d, want 200", code)
		}
	}
	if got := fetcher.calls.Load(); got != 1 {
		t.Fatalf("expected 1 upstream preview call via singleflight, got %d", got)
	}
}

func TestNowPlayingStalePreviewDoesNotOverwriteNewTrack(t *testing.T) {
	var seq atomic.Int32
	spotifyClient := spotify.NewClient(staticToken("tok"), &http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			n := seq.Add(1)
			var body string
			if n == 1 {
				body = `{"is_playing":true,"item":{"id":"old","name":"Old Track","artists":[{"name":"A"}],"album":{"name":"Al"}}}`
			} else {
				body = `{"is_playing":true,"item":{"id":"new","name":"New Track","artists":[{"name":"B"}],"album":{"name":"Al"}}}`
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": {"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	})

	preview := &blockingPreview{
		started: make(chan struct{}, 1),
		release: make(chan struct{}),
		url:     "https://cdns.example/old.mp3",
	}

	h := spotify.NewHandler(nil, nil, spotifyClient, preview, testLoginSecret)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	h.SetShutdownContext(ctx)

	rec := newSSERecorder()
	done := make(chan struct{})
	go func() {
		defer close(done)
		h.NowPlayingSSE(rec, httptest.NewRequest(http.MethodGet, "/music/now-playing", nil).WithContext(ctx))
	}()

	select {
	case <-preview.started:
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for preview lookup")
	}

	// Cancel while old preview is still in flight, then unblock it and wait cleanly.
	cancel()
	close(preview.release)
	<-done
	h.Wait()

	if strings.Contains(rec.BodyString(), "old.mp3") {
		t.Fatalf("unexpected stale preview leaked after cancel: %q", rec.BodyString())
	}
}
