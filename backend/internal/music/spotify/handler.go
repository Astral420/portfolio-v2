package spotify

import (
	"bytes"
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/go-chi/chi/v5"
)

const (
	loginSecretHeader = "X-Admin-Secret"
	nowPlayingPoll    = 10 * time.Second
	sseKeepAlive      = 25 * time.Second
)

type Handler struct {
	queries     *database.Queries
	auth        *Auth
	client      *Client
	previews    PreviewFetcher
	loginSecret string

	npMu          sync.Mutex
	npSubs        map[chan []byte]struct{}
	npLast        []byte
	npCancel      context.CancelFunc
	npTrackID     string
	npPreviewURL  string
	npPreviewStop context.CancelFunc
}

func NewHandler(queries *database.Queries, auth *Auth, client *Client, previews PreviewFetcher, loginSecret string) *Handler {
	return &Handler{
		queries:     queries,
		auth:        auth,
		client:      client,
		previews:    previews,
		loginSecret: loginSecret,
		npSubs:      make(map[chan []byte]struct{}),
	}
}

func (h *Handler) MusicRouter(r chi.Router) {
	r.Get("/login", h.login)
	r.Get("/callback", h.callback)
	r.Get("/recent", h.recent)
	r.Get("/albums", h.albums)
	r.Get("/artists", h.artists)
	r.Get("/tracks/{trackID}/preview", h.preview)
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	provided := r.Header.Get(loginSecretHeader)
	if h.loginSecret == "" || subtle.ConstantTimeCompare([]byte(provided), []byte(h.loginSecret)) != 1 {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}

	if !h.auth.Configured() {
		http.Error(w, "spotify auth is not configured", http.StatusServiceUnavailable)
		return
	}

	state, err := generateState()
	if err != nil {
		http.Error(w, "failed to generate oauth state", http.StatusInternalServerError)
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

	http.Redirect(w, r, h.auth.AuthURL(state), http.StatusFound)
}

func (h *Handler) callback(w http.ResponseWriter, r *http.Request) {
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
		http.Error(w, "invalid oauth state", http.StatusBadRequest)
		return
	}

	if oauthErr := r.URL.Query().Get("error"); oauthErr != "" {
		http.Error(w, "spotify authorization denied", http.StatusBadRequest)
		return
	}

	code := r.URL.Query().Get("code")
	if code == "" {
		http.Error(w, "missing authorization code", http.StatusBadRequest)
		return
	}

	if err := h.auth.Exchange(r.Context(), code); err != nil {
		http.Error(w, "failed to exchange authorization code", http.StatusBadGateway)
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
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	_ = http.NewResponseController(w).SetWriteDeadline(time.Time{})

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	ch, initial := h.subscribeNowPlaying()
	defer h.unsubscribeNowPlaying(ch)

	if len(initial) > 0 {
		if _, err := fmt.Fprintf(w, "event: now-playing\ndata: %s\n\n", initial); err != nil {
			return
		}
		flusher.Flush()
	}

	keepAlive := time.NewTicker(sseKeepAlive)
	defer keepAlive.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case payload := <-ch:
			if _, err := fmt.Fprintf(w, "event: now-playing\ndata: %s\n\n", payload); err != nil {
				return
			}
			flusher.Flush()
		case <-keepAlive.C:
			if _, err := fmt.Fprint(w, ": keepalive\n\n"); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

func (h *Handler) subscribeNowPlaying() (chan []byte, []byte) {
	ch := make(chan []byte, 1)
	h.npMu.Lock()
	defer h.npMu.Unlock()

	h.npSubs[ch] = struct{}{}
	if h.npCancel == nil && h.client != nil {
		ctx, cancel := context.WithCancel(context.Background())
		h.npCancel = cancel
		go h.pollNowPlaying(ctx)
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
		case np.TrackID == h.npTrackID:
			np.PreviewURL = h.npPreviewURL
		default:
			if h.npPreviewStop != nil {
				h.npPreviewStop()
				h.npPreviewStop = nil
			}
			h.npTrackID = np.TrackID
			h.npPreviewURL = ""
			if cachedOK {
				h.npPreviewURL = cachedURL
				np.PreviewURL = cachedURL
			} else if h.previews != nil {
				previewCtx, h.npPreviewStop = context.WithCancel(ctx)
				fetchPreview = true
				trackCopy = *np
			}
		}
		h.npMu.Unlock()

		h.broadcastNowPlaying(np)

		if fetchPreview {
			go h.resolveNowPlayingPreview(previewCtx, trackCopy)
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

func (h *Handler) resolveNowPlayingPreview(ctx context.Context, track NowPlaying) {
	reqCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()

	url, err := h.previews.PreviewURL(reqCtx, track.ISRC, track.Name, track.ArtistName)
	if err != nil || ctx.Err() != nil {
		return
	}

	// Best-effort cache in SQLite (updates 0 rows cleanly if track isn't synced yet).
	if h.queries != nil {
		saveCtx, saveCancel := context.WithTimeout(context.Background(), 3*time.Second)
		_ = h.queries.SetPreview(saveCtx, database.SetPreviewParams{
			TrackID:    track.TrackID,
			PreviewUrl: toNullString(url),
			ExpiresAt:  previewExpiresAt(url, time.Now()),
		})
		saveCancel()
	}

	if url == "" {
		return
	}

	h.npMu.Lock()
	if h.npTrackID != track.TrackID {
		h.npMu.Unlock()
		return
	}
	h.npPreviewURL = url
	var updated NowPlaying
	if err := json.Unmarshal(h.npLast, &updated); err != nil || updated.TrackID != track.TrackID {
		updated = track
	}
	updated.PreviewURL = url
	h.npMu.Unlock()

	h.broadcastNowPlaying(&updated)
}

func (h *Handler) broadcastNowPlaying(np *NowPlaying) {
	payload, err := json.Marshal(np)
	if err != nil {
		return
	}

	h.npMu.Lock()
	defer h.npMu.Unlock()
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
		http.Error(w, "failed to load recently played", http.StatusInternalServerError)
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
	writeJSON(w, http.StatusOK, out)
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
		http.Error(w, "failed to load recent albums", http.StatusInternalServerError)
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
	writeJSON(w, http.StatusOK, out)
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
		http.Error(w, "failed to load recent artists", http.StatusInternalServerError)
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
	writeJSON(w, http.StatusOK, out)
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
			http.Error(w, "track not found", http.StatusNotFound)
			return
		}
		http.Error(w, "failed to load track", http.StatusInternalServerError)
		return
	}

	now := time.Now().Unix()
	if track.PreviewUrl.Valid && track.ExpiresAt > now {
		writeJSON(w, http.StatusOK, previewJSON{
			TrackID:    track.TrackID,
			PreviewURL: nullStringPtr(track.PreviewUrl),
			ExpiresAt:  track.ExpiresAt,
		})
		return
	}

	if h.previews == nil {
		http.Error(w, "preview provider not configured", http.StatusServiceUnavailable)
		return
	}

	url, err := h.previews.PreviewURL(r.Context(), track.Isrc.String, track.Name, track.ArtistName)
	if err != nil {
		http.Error(w, "failed to fetch preview", http.StatusBadGateway)
		return
	}

	expiresAt := previewExpiresAt(url, time.Now())

	if err := h.queries.SetPreview(r.Context(), database.SetPreviewParams{
		TrackID:    track.TrackID,
		PreviewUrl: toNullString(url),
		ExpiresAt:  expiresAt,
	}); err != nil {
		http.Error(w, "failed to save preview", http.StatusInternalServerError)
		return
	}

	writeJSON(w, http.StatusOK, previewJSON{
		TrackID:    track.TrackID,
		PreviewURL: nullStringPtr(toNullString(url)),
		ExpiresAt:  expiresAt,
	})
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

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
