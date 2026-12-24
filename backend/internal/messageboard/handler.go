package messageboard

import (
	"database/sql"
	"encoding/json"
	"net/http"

	"github.com/go-chi/chi/v5"
)

type Handler struct {
	db *sql.DB
}

func NewHandler(db *sql.DB) *Handler {
	return &Handler{db: db}
}

func (h *Handler) RegisterRoutes(r chi.Router) {
	r.Get("/", h.listMessages)
	r.Post("/", h.postMessage)
}

func (h *Handler) listMessages(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode([]string{})
}

func (h *Handler) postMessage(w http.ResponseWriter, r *http.Request) {
	w.WriteHeader(http.StatusCreated)
}
