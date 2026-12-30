package spotify

import (
	"bytes"
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/httpx"
	"github.com/go-chi/chi/v5"
	"golang.org/x/sync/singleflight"
)

const (
	loginSecretHeader     = "X-Admin-Secret"
	maxLoginFormBytes     = 4096
	defaultLoginLimit     = 5
	defaultLoginWin       = time.Minute
	nowPlayingPoll        = 10 * time.Second
	sseKeepAlive          = 25 * time.Second
	defaultMaxSSE         = 100
	defaultMaxSSELifetime = 15 * time.Minute
	defaultPreviewLimit   = 60
	defaultPreviewWin     = time.Minute
	previewFetchTimeout   = 10 * time.Second
)

const loginFormHTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Spotify Authorization</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #111; color: #f5f5f5; }
  form { width: min(320px, calc(100vw - 2rem)); padding: 1.5rem; border: 1px solid #333; border-radius: 8px; background: #1a1a1a; }
  h1 { margin: 0 0 1rem; font-size: 1.1rem; font-weight: 600; }
  label { display: block; margin-bottom: 0.4rem; font-size: 0.875rem; color: #ccc; }
  input { width: 100%; box-sizing: border-box; padding: 0.6rem 0.7rem; border: 1px solid #444; border-radius: 6px; background: #111; color: #fff; font-size: 0.95rem; }
  button { width: 100%; margin-top: 1rem; padding: 0.65rem; border: 0; border-radius: 6px; background: #1db954; color: #000; font-weight: 600; font-size: 0.95rem; cursor: pointer; }
</style>
</head>
<body>
<form method="post" action="/music/login">
  <h1>Spotify Re-Authorization</h1>
  <label for="secret">Admin secret</label>
  <input id="secret" type="password" name="secret" required autocomplete="off" autofocus>
  <button type="submit">Continue to Spotify</button>
</form>
</body>
</html>
`

var errSavePreview = errors.New("failed to save preview")

type Handler struct {
	queries        *database.Queries
	auth           *Auth
	client         *Client
	previews       PreviewFetcher
	loginSecret    string
	logger         *slog.Logger
	shutdownCtx    context.Context
	sseGuard       *httpx.SSEGuard
	maxSSELifetime time.Duration
	loginLimiter   *httpx.RateLimiter
	previewLimiter *httpx.RateLimiter
	previewSF      singleflight.Group

	wg sync.WaitGroup

	npMu          sync.Mutex
	npSubs        map[chan []byte]struct{}
	npLast        []byte
	npCancel      context.CancelFunc
	npTrackID     string
	npGen         uint64
	npPreviewURL  string
	npPreviewStop context.CancelFunc
}

func NewHandler(queries *database.Queries, auth *Auth, client *Client, previews PreviewFetcher, loginSecret string) *Handler {
	return &Handler{
		queries:        queries,
		auth:           auth,
		client:         client,
		previews:       previews,
		loginSecret:    loginSecret,
		shutdownCtx:    context.Background(),
		sseGuard:       httpx.NewSSEGuard(defaultMaxSSE),
		maxSSELifetime: defaultMaxSSELifetime,
		loginLimiter:   httpx.NewRateLimiter(defaultLoginLimit, defaultLoginWin),
		previewLimiter: httpx.NewRateLimiter(defaultPreviewLimit, defaultPreviewWin),
		npSubs:         make(map[chan []byte]struct{}),
	}
}

func (h *Handler) SetLogger(logger *slog.Logger) {
	h.logger = logger
}

func (h *Handler) SetShutdownContext(ctx context.Context) {
	if ctx != nil {
		h.shutdownCtx = ctx
	}
}

func (h *Handler) SetSSEGuard(guard *httpx.SSEGuard) {
	h.sseGuard = guard
}

func (h *Handler) SetMaxSSELifetime(d time.Duration) {
	h.maxSSELifetime = d
}

func (h *Handler) SetLoginLimiter(limiter *httpx.RateLimiter) {
	h.loginLimiter = limiter
}

func (h *Handler) SetPreviewLimiter(limiter *httpx.RateLimiter) {
	h.previewLimiter = limiter
}

// Wait blocks until all background now-playing goroutines have exited.
func (h *Handler) Wait() {
	h.wg.Wait()
}

func (h *Handler) log() *slog.Logger {
	if h.logger != nil {
		return h.logger
	}
	return slog.Default()
}

func (h *Handler) MusicRouter(r chi.Router) {
	r.With(h.loginLimiter.Middleware).Get("/login", h.login)
	r.With(h.loginLimiter.Middleware).Post("/login", h.loginPost)
	r.Get("/callback", h.callback)
	r.Get("/recent", h.recent)
	r.Get("/albums", h.albums)
	r.Get("/artists", h.artists)
	r.With(h.previewLimiter.Middleware).Get("/tracks/{trackID}/preview", h.preview)
}

func (h *Handler) validLoginSecret(provided string) bool {
	return h.loginSecret != "" && subtle.ConstantTimeCompare([]byte(provided), []byte(h.loginSecret)) == 1
}

func (h *Handler) beginOAuthRedirect(w http.ResponseWriter, r *http.Request, redirectStatus int) {
	if h.auth == nil || !h.auth.Configured() {
		httpx.WriteError(w, http.StatusServiceUnavailable, "spotify auth is not configured")
		return
	}

	state, err := generateState()
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "failed to generate oauth state")
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name:     stateCookie,
		Value:    state,
		Path:     "/music",
		MaxAge:   600,
		HttpOnly: true,
		Secure:   h.auth.CookieSecure(),
		SameSite: http.SameSiteLaxMode,
	})

	http.Redirect(w, r, h.auth.AuthURL(state), redirectStatus)
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	if len(r.Header.Values(loginSecretHeader)) > 0 {
		if !h.validLoginSecret(r.Header.Get(loginSecretHeader)) {
			httpx.WriteError(w, http.StatusForbidden, "forbidden")
			return
		}
		h.beginOAuthRedirect(w, r, http.StatusFound)
		return
	}

	if strings.Contains(r.Header.Get("Accept"), "text/html") {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(loginFormHTML))
		return
	}

	httpx.WriteError(w, http.StatusForbidden, "forbidden")
}

func (h *Handler) loginPost(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxLoginFormBytes)
	defer r.Body.Close()

	if err := r.ParseForm(); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			httpx.WriteError(w, http.StatusRequestEntityTooLarge, "request body too large")
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "invalid form body")
		return
	}

	provided := r.PostFormValue("secret")
	if provided == "" {
		provided = r.Header.Get(loginSecretHeader)
	}
	if !h.validLoginSecret(provided) {
		httpx.WriteError(w, http.StatusForbidden, "forbidden")
		return
	}

	h.beginOAuthRedirect(w, r, http.StatusSeeOther)
}

func (h *Handler) callback(w http.ResponseWriter, r *http.Request) {
	if h.auth == nil || !h.auth.Configured() {
		httpx.WriteError(w, http.StatusServiceUnavailable, "spotify auth is not configured")
		return
	}

	cookie, err := r.Cookie(stateCookie)

	// Always clear the single-use state cookie after the callback arrives.
	http.SetCookie(w, &http.Cookie{
		Name:     stateCookie,
		Value:    "",
		Path:     "/music",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   h.auth.CookieSecure(),
		SameSite: http.SameSiteLaxMode,
	})

	state := r.URL.Query().Get("state")
	if err != nil || state == "" || subtle.ConstantTimeCompare([]byte(cookie.Value), []byte(state)) != 1 {
		httpx.WriteError(w, http.StatusBadRequest, "invalid oauth state")
		return
	}

	if oauthErr := r.URL.Query().Get("error"); oauthErr != "" {
		httpx.WriteError(w, http.StatusBadRequest, "spotify authorization denied")
		return
	}

	code := r.URL.Query().Get("code")
	if code == "" {
		httpx.WriteError(w, http.StatusBadRequest, "missing authorization code")
		return
	}

	if err := h.auth.Exchange(r.Context(), code); err != nil {
		h.log().Warn("spotify oauth code exchange failed", "err", err)
		httpx.WriteError(w, http.StatusBadGateway, "failed to exchange authorization code")
		return
	}

	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte("spotify authorized"))
}

// NowPlayingSSE streams Spotify currently-playing updates over Server-Sent Events.
// Mount this outside middleware.Timeout so connections stay open.
func (h *Handler) NowPlayingSSE(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		httpx.WriteError(w, http.StatusInternalServerError, "streaming unsupported")
		return
	}
	ip := httpx.ClientIP(r)
	allowed, perClient := h.sseGuard.AcquireClient(ip)
	if !allowed {
		if perClient {
			w.Header().Set("Retry-After", "5")
			httpx.WriteError(w, http.StatusTooManyRequests, "too many active connections for client")
			return
		}
		httpx.WriteError(w, http.StatusServiceUnavailable, "too many active connections")
		return
	}
	defer h.sseGuard.ReleaseClient(ip)

	httpx.SetSSEHeaders(w)

	ch, initial := h.subscribeNowPlaying()
	defer h.unsubscribeNowPlaying(ch)

	if len(initial) > 0 {
		if err := httpx.WriteSSE(w, flusher, func(w http.ResponseWriter) error {
			_, err := fmt.Fprintf(w, "event: now-playing\ndata: %s\n\n", initial)
			return err
		}); err != nil {
			return
		}
	}

	keepAlive := time.NewTicker(sseKeepAlive)
	defer keepAlive.Stop()

	var lifetimeCh <-chan time.Time
	if h.maxSSELifetime > 0 {
		timer := time.NewTimer(h.maxSSELifetime)
		defer timer.Stop()
		lifetimeCh = timer.C
	}

	for {
		select {
		case <-r.Context().Done():
			return
		case <-h.shutdownCtx.Done():
			return
		case <-lifetimeCh:
			return
		case payload := <-ch:
			if err := httpx.WriteSSE(w, flusher, func(w http.ResponseWriter) error {
				_, err := fmt.Fprintf(w, "event: now-playing\ndata: %s\n\n", payload)
				return err
			}); err != nil {
				return
			}
		case <-keepAlive.C:
			if err := httpx.WriteSSE(w, flusher, func(w http.ResponseWriter) error {
				_, err := fmt.Fprint(w, ": keepalive\n\n")
				return err
			}); err != nil {
				return
			}
		}
	}
}

func (h *Handler) subscribeNowPlaying() (chan []byte, []byte) {
	ch := make(chan []byte, 1)
	h.npMu.Lock()
	defer h.npMu.Unlock()

	h.npSubs[ch] = struct{}{}
	if h.npCancel == nil && h.client != nil && h.shutdownCtx.Err() == nil {
		ctx, cancel := context.WithCancel(h.shutdownCtx)
		h.npCancel = cancel
		h.wg.Add(1)
		go func() {
			defer h.wg.Done()
			h.pollNowPlaying(ctx)
		}()
	}
	return ch, h.npLast
}

func (h *Handler) unsubscribeNowPlaying(ch chan []byte) {
	h.npMu.Lock()
	defer h.npMu.Unlock()

	delete(h.npSubs, ch)
	if len(h.npSubs) == 0 {
		if h.npPreviewStop != nil {
			h.npPreviewStop()
			h.npPreviewStop = nil
		}
		if h.npCancel != nil {
			h.npCancel()
			h.npCancel = nil
		}
	}
}

func (h *Handler) pollNowPlaying(ctx context.Context) {
	fetch := func() time.Duration {
		reqCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
		np, err := h.client.NowPlaying(reqCtx)
		cancel()
		if err != nil {
			if errors.Is(err, ErrNotAuthorized) {
				np = &NowPlaying{IsPlaying: false}
			} else {
				return retryDelay(err, nowPlayingPoll)
			}
		}

		// Pre-check SQLite outside npMu when the track changes.
		h.npMu.Lock()
		changed := np.TrackID != h.npTrackID
		h.npMu.Unlock()

		var cachedURL string
		var cachedOK bool
		if changed && np.TrackID != "" {
			cachedURL, cachedOK = h.cachedPreview(ctx, np.TrackID)
		}

		var (
			fetchPreview bool
			previewCtx   context.Context
			trackCopy    NowPlaying
			gen          uint64
		)

		h.npMu.Lock()
		switch {
		case np.TrackID == "":
			if h.npPreviewStop != nil {
				h.npPreviewStop()
				h.npPreviewStop = nil
			}
			h.npTrackID = ""
			h.npPreviewURL = ""
			h.npGen++
		case np.TrackID == h.npTrackID:
			np.PreviewURL = h.npPreviewURL
		default:
			if h.npPreviewStop != nil {
				h.npPreviewStop()
				h.npPreviewStop = nil
			}
			h.npTrackID = np.TrackID
			h.npPreviewURL = ""
			h.npGen++
			gen = h.npGen
			if cachedOK {
				h.npPreviewURL = cachedURL
				np.PreviewURL = cachedURL
			} else if h.previews != nil {
				previewCtx, h.npPreviewStop = context.WithCancel(ctx)
				fetchPreview = true
				trackCopy = *np
			}
		}
		h.broadcastNowPlayingLocked(np)
		h.npMu.Unlock()

		if fetchPreview {
			h.wg.Add(1)
			go func() {
				defer h.wg.Done()
				h.resolveNowPlayingPreview(previewCtx, trackCopy, gen)
			}()
		}
		return nowPlayingPoll
	}

	timer := time.NewTimer(fetch())
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			timer.Reset(fetch())
		}
	}
}

func (h *Handler) cachedPreview(ctx context.Context, trackID string) (string, bool) {
	if h.queries == nil {
		return "", false
	}
	dbCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	track, err := h.queries.GetTrack(dbCtx, trackID)
	if err != nil || !track.PreviewUrl.Valid || track.ExpiresAt <= time.Now().Unix() {
		return "", false
	}
	return track.PreviewUrl.String, true
}

func (h *Handler) resolveNowPlayingPreview(ctx context.Context, track NowPlaying, gen uint64) {
	reqCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()

	url, err := h.previews.PreviewURL(reqCtx, track.ISRC, track.Name, track.ArtistName)
	if err != nil {
		if ctx.Err() == nil {
			h.log().Warn("now-playing preview lookup failed", "track_id", track.TrackID, "err", err)
		}
		return
	}
	if ctx.Err() != nil {
		return
	}

	// Best-effort cache in SQLite (updates 0 rows cleanly if track isn't synced yet).
	if h.queries != nil {
		saveCtx, saveCancel := context.WithTimeout(h.shutdownCtx, 3*time.Second)
		if err := h.queries.SetPreview(saveCtx, database.SetPreviewParams{
			TrackID:    track.TrackID,
			PreviewUrl: toNullString(url),
			ExpiresAt:  previewExpiresAt(url, time.Now()),
		}); err != nil && h.shutdownCtx.Err() == nil {
			h.log().Warn("failed to cache now-playing preview", "track_id", track.TrackID, "err", err)
		}
		saveCancel()
	}

	if url == "" {
		return
	}

	h.npMu.Lock()
	defer h.npMu.Unlock()
	if h.npTrackID != track.TrackID || h.npGen != gen {
		return
	}
	h.npPreviewURL = url
	var updated NowPlaying
	if err := json.Unmarshal(h.npLast, &updated); err != nil || updated.TrackID != track.TrackID {
		updated = track
	}
	updated.PreviewURL = url
	h.broadcastNowPlayingLocked(&updated)
}

func (h *Handler) broadcastNowPlayingLocked(np *NowPlaying) {
	payload, err := json.Marshal(np)
	if err != nil {
		return
	}
	if bytes.Equal(payload, h.npLast) {
		return
	}
	h.npLast = payload
	for ch := range h.npSubs {
		select {
		case ch <- payload:
		default:
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- payload:
			default:
			}
		}
	}
}

type recentTrackJSON struct {
	PlayedAt   int64   `json:"played_at"`
	TrackID    string  `json:"track_id"`
	Name       string  `json:"name"`
	ArtistName string  `json:"artist_name"`
	SpotifyURL string  `json:"spotify_url"`
	ImageURL   *string `json:"image_url"`
}

func (h *Handler) recent(w http.ResponseWriter, r *http.Request) {
	rows, err := h.queries.ListRecentlyPlayed(r.Context(), parseLimit(r, 24))
	if err != nil {
		h.log().Error("failed to list recently played tracks", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "failed to load recently played")
		return
	}

	out := make([]recentTrackJSON, 0, len(rows))
	for _, row := range rows {
		out = append(out, recentTrackJSON{
			PlayedAt:   row.PlayedAt,
			TrackID:    row.TrackID,
			Name:       row.Name,
			ArtistName: row.ArtistName,
			SpotifyURL: row.SpotifyUrl,
			ImageURL:   nullStringPtr(row.ImageUrl),
		})
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}

type recentAlbumJSON struct {
	AlbumID        string  `json:"album_id"`
	Name           string  `json:"name"`
	ArtistName     string  `json:"artist_name"`
	SpotifyURL     *string `json:"spotify_url"`
	ImageURL       *string `json:"image_url"`
	PreviewTrackID string  `json:"preview_track_id"`
	LastPlayedAt   int64   `json:"last_played_at"`
}

func (h *Handler) albums(w http.ResponseWriter, r *http.Request) {
	rows, err := h.queries.ListRecentAlbums(r.Context(), parseLimit(r, 20))
	if err != nil {
		h.log().Error("failed to list recent albums", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "failed to load recent albums")
		return
	}

	out := make([]recentAlbumJSON, 0, len(rows))
	for _, row := range rows {
		out = append(out, recentAlbumJSON{
			AlbumID:        row.AlbumID,
			Name:           row.Name,
			ArtistName:     row.ArtistName,
			SpotifyURL:     nullStringPtr(row.SpotifyUrl),
			ImageURL:       nullStringPtr(row.ImageUrl),
			PreviewTrackID: row.PreviewTrackID,
			LastPlayedAt:   row.LastPlayedAt,
		})
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}

type recentArtistJSON struct {
	ArtistID       string  `json:"artist_id"`
	Name           string  `json:"name"`
	SpotifyURL     string  `json:"spotify_url"`
	ImageURL       *string `json:"image_url"`
	PreviewTrackID string  `json:"preview_track_id"`
	LastPlayedAt   int64   `json:"last_played_at"`
}

func (h *Handler) artists(w http.ResponseWriter, r *http.Request) {
	rows, err := h.queries.ListRecentArtists(r.Context(), parseLimit(r, 20))
	if err != nil {
		h.log().Error("failed to list recent artists", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "failed to load recent artists")
		return
	}

	out := make([]recentArtistJSON, 0, len(rows))
	for _, row := range rows {
		out = append(out, recentArtistJSON{
			ArtistID:       row.ArtistID,
			Name:           row.Name,
			SpotifyURL:     row.SpotifyUrl,
			ImageURL:       nullStringPtr(row.ImageUrl),
			PreviewTrackID: row.PreviewTrackID,
			LastPlayedAt:   row.LastPlayedAt,
		})
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}

type previewJSON struct {
	TrackID    string  `json:"track_id"`
	PreviewURL *string `json:"preview_url"`
	ExpiresAt  int64   `json:"expires_at"`
}

func (h *Handler) preview(w http.ResponseWriter, r *http.Request) {
	trackID := chi.URLParam(r, "trackID")
	track, err := h.queries.GetTrack(r.Context(), trackID)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			httpx.WriteError(w, http.StatusNotFound, "track not found")
			return
		}
		h.log().Error("failed to load track for preview", "track_id", trackID, "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "failed to load track")
		return
	}

	now := time.Now().Unix()
	if track.PreviewUrl.Valid && track.ExpiresAt > now {
		httpx.WriteJSON(w, http.StatusOK, previewJSON{
			TrackID:    track.TrackID,
			PreviewURL: nullStringPtr(track.PreviewUrl),
			ExpiresAt:  track.ExpiresAt,
		})
		return
	}

	if h.previews == nil {
		httpx.WriteError(w, http.StatusServiceUnavailable, "preview provider not configured")
		return
	}

	v, err, _ := h.previewSF.Do(track.TrackID, func() (any, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), previewFetchTimeout)
		defer cancel()

		// Re-check cache in case an earlier flight just populated it.
		if cached, dbErr := h.queries.GetTrack(ctx, track.TrackID); dbErr == nil &&
			cached.PreviewUrl.Valid && cached.ExpiresAt > time.Now().Unix() {
			return previewJSON{
				TrackID:    cached.TrackID,
				PreviewURL: nullStringPtr(cached.PreviewUrl),
				ExpiresAt:  cached.ExpiresAt,
			}, nil
		}

		url, fetchErr := h.previews.PreviewURL(ctx, track.Isrc.String, track.Name, track.ArtistName)
		if fetchErr != nil {
			h.log().Warn("deezer preview lookup failed", "track_id", track.TrackID, "err", fetchErr)
			return nil, fetchErr
		}

		expiresAt := previewExpiresAt(url, time.Now())
		if saveErr := h.queries.SetPreview(ctx, database.SetPreviewParams{
			TrackID:    track.TrackID,
			PreviewUrl: toNullString(url),
			ExpiresAt:  expiresAt,
		}); saveErr != nil {
			h.log().Error("failed to save track preview", "track_id", track.TrackID, "err", saveErr)
			return nil, errSavePreview
		}

		return previewJSON{
			TrackID:    track.TrackID,
			PreviewURL: nullStringPtr(toNullString(url)),
			ExpiresAt:  expiresAt,
		}, nil
	})
	if err != nil {
		if errors.Is(err, errSavePreview) {
			httpx.WriteError(w, http.StatusInternalServerError, "failed to save preview")
			return
		}
		httpx.WriteError(w, http.StatusBadGateway, "failed to fetch preview")
		return
	}

	httpx.WriteJSON(w, http.StatusOK, v.(previewJSON))
}

func parseLimit(r *http.Request, fallback int64) int64 {
	raw := r.URL.Query().Get("limit")
	if raw == "" {
		return fallback
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 1 {
		return fallback
	}
	return min(n, 100)
}

func nullStringPtr(ns sql.NullString) *string {
	if !ns.Valid {
		return nil
	}
	s := ns.String
	return &s
}
