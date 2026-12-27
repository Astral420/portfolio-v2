package spotify

import (
	"database/sql"

	"github.com/go-chi/chi/v5"
)

type Handler struct {
	db *sql.DB
}

func NewHandler(db *sql.DB) *Handler {
	return &Handler{db: db}
}

func (h *Handler) MusicRouter(r chi.Router) {
	r.Get("/")
	r.Get("/callback")
}
