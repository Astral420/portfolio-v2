package messageboard

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/httpx"
	"github.com/go-chi/chi/v5"
)

const (
	defaultLimit      = 20
	maxLimit          = 100
	maxBodyBytes      = 4096
	maxNameLength     = 30
	maxMessageLength  = 255
	sseKeepAlive      = 25 * time.Second
	sseBufferSize     = 16
	defaultMaxSSE     = 100
	defaultPostLimit  = 10
	defaultPostWindow = time.Minute
)

type Handler struct {
	queries     *database.Queries
	logger      *slog.Logger
	shutdownCtx context.Context
	sseGuard    *httpx.SSEGuard
	postLimiter *httpx.RateLimiter

	mu   sync.Mutex
	subs map[chan []byte]struct{}
}

func NewHandler(db *sql.DB) *Handler {
	return &Handler{
		queries:     database.New(db),
		shutdownCtx: context.Background(),
		sseGuard:    httpx.NewSSEGuard(defaultMaxSSE),
		postLimiter: httpx.NewRateLimiter(defaultPostLimit, defaultPostWindow),
		subs:        make(map[chan []byte]struct{}),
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

func (h *Handler) SetPostLimiter(limiter *httpx.RateLimiter) {
	h.postLimiter = limiter
}

func (h *Handler) log() *slog.Logger {
	if h.logger != nil {
		return h.logger
	}
	return slog.Default()
}

func (h *Handler) MessageRouter(r chi.Router) {
	r.Get("/", h.listMessages)
	r.With(h.postLimiter.Middleware).Post("/", h.postMessage)
}

type messageJSON struct {
	MessageID   int64   `json:"message_id"`
	Name        *string `json:"name"`
	MessageBody string  `json:"message_body"`
	CreatedAt   string  `json:"created_at"`
}

type listMessagesResponse struct {
	Messages   []messageJSON `json:"messages"`
	NextBefore *int64        `json:"next_before"`
}

type createMessageRequest struct {
	Name        *string `json:"name"`
	MessageBody string  `json:"message_body"`
}

func (h *Handler) listMessages(w http.ResponseWriter, r *http.Request) {
	limit := parseLimit(r)
	fetchLimit := limit + 1

	var (
		rows []database.Message
		err  error
	)

	if rawBefore := strings.TrimSpace(r.URL.Query().Get("before")); rawBefore != "" {
		before, parseErr := strconv.ParseInt(rawBefore, 10, 64)
		if parseErr != nil || before < 1 {
			httpx.WriteError(w, http.StatusBadRequest, "invalid before cursor")
			return
		}
		rows, err = h.queries.ListMessagesBefore(r.Context(), database.ListMessagesBeforeParams{
			MessageID: before,
			Limit:     fetchLimit,
		})
	} else {
		rows, err = h.queries.ListMessages(r.Context(), fetchLimit)
	}
	if err != nil {
		h.log().Error("failed to list messages", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "failed to load messages")
		return
	}

	var nextBefore *int64
	if int64(len(rows)) > limit {
		rows = rows[:limit]
		id := rows[len(rows)-1].MessageID
		nextBefore = &id
	}

	out := make([]messageJSON, 0, len(rows))
	for _, row := range rows {
		out = append(out, toMessageJSON(row))
	}

	httpx.WriteJSON(w, http.StatusOK, listMessagesResponse{
		Messages:   out,
		NextBefore: nextBefore,
	})
}

func (h *Handler) postMessage(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	defer r.Body.Close()

	var req createMessageRequest
	if err := decodeJSONBody(r.Body, &req); err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			httpx.WriteError(w, http.StatusRequestEntityTooLarge, "request body too large")
			return
		}
		httpx.WriteError(w, http.StatusBadRequest, "invalid request body")
		return
	}

	body := strings.TrimSpace(req.MessageBody)
	if body == "" {
		httpx.WriteError(w, http.StatusBadRequest, "message_body is required")
		return
	}
	if utf8.RuneCountInString(body) > maxMessageLength {
		httpx.WriteError(w, http.StatusBadRequest, "message_body must be 255 characters or fewer")
		return
	}

	var name sql.NullString
	if req.Name != nil {
		trimmed := strings.TrimSpace(*req.Name)
		if utf8.RuneCountInString(trimmed) > maxNameLength {
			httpx.WriteError(w, http.StatusBadRequest, "name must be 30 characters or fewer")
			return
		}
		if trimmed != "" {
			name = sql.NullString{String: trimmed, Valid: true}
		}
	}

	created, err := h.queries.CreateMessage(r.Context(), database.CreateMessageParams{
		Name:        name,
		MessageBody: body,
	})
	if err != nil {
		h.log().Error("failed to save message", "err", err)
		httpx.WriteError(w, http.StatusInternalServerError, "failed to save message")
		return
	}

	msg := toMessageJSON(created)
	if payload, err := json.Marshal(msg); err == nil {
		h.broadcast(payload)
	}

	httpx.WriteJSON(w, http.StatusCreated, msg)
}

// StreamMessages streams newly created messages over Server-Sent Events.
// Mount this outside middleware.Timeout so connections stay open.
func (h *Handler) StreamMessages(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	if !h.sseGuard.Acquire() {
		httpx.WriteError(w, http.StatusServiceUnavailable, "too many active connections")
		return
	}
	defer h.sseGuard.Release()

	httpx.SetSSEHeaders(w)

	ch := h.subscribe()
	defer h.unsubscribe(ch)

	if err := httpx.WriteSSE(w, flusher, func(w http.ResponseWriter) error {
		_, err := fmt.Fprint(w, ": connected\n\n")
		return err
	}); err != nil {
		return
	}

	keepAlive := time.NewTicker(sseKeepAlive)
	defer keepAlive.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-h.shutdownCtx.Done():
			return
		case payload := <-ch:
			if err := httpx.WriteSSE(w, flusher, func(w http.ResponseWriter) error {
				_, err := fmt.Fprintf(w, "event: message\ndata: %s\n\n", payload)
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

func (h *Handler) subscribe() chan []byte {
	ch := make(chan []byte, sseBufferSize)
	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *Handler) unsubscribe(ch chan []byte) {
	h.mu.Lock()
	delete(h.subs, ch)
	h.mu.Unlock()
}

func (h *Handler) broadcast(payload []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		select {
		case ch <- payload:
		default:
		}
	}
}

func toMessageJSON(m database.Message) messageJSON {
	var name *string
	if m.Name.Valid {
		s := m.Name.String
		name = &s
	}
	return messageJSON{
		MessageID:   m.MessageID,
		Name:        name,
		MessageBody: m.MessageBody,
		CreatedAt:   m.CreatedAt,
	}
}

func parseLimit(r *http.Request) int64 {
	raw := strings.TrimSpace(r.URL.Query().Get("limit"))
	if raw == "" {
		return defaultLimit
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n < 1 {
		return defaultLimit
	}
	return min(n, maxLimit)
}

func decodeJSONBody(r io.Reader, dst any) error {
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		if err == nil {
			return errors.New("unexpected trailing data")
		}
		return err
	}
	return nil
}
