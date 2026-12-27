package spotify

import (
	"crypto/subtle"
	"database/sql"
	"net/http"

	"github.com/go-chi/chi/v5"
)

type Handler struct {
	db   *sql.DB
	auth *Auth
}

func NewHandler(db *sql.DB, auth *Auth) *Handler {
	return &Handler{db: db, auth: auth}
}

func (h *Handler) MusicRouter(r chi.Router) {
	r.Get("/login", h.login)
	r.Get("/callback", h.callback)
}

// Auth related
func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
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
