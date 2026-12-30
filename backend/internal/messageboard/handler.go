package messageboard

import (
	"context"
	"crypto/subtle"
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
	"sync/atomic"
	"time"
	"unicode/utf8"

	"github.com/Astral420/portfolio-v2/internal/database"
	"github.com/Astral420/portfolio-v2/internal/httpx"
	"github.com/go-chi/chi/v5"
)

const (
	defaultLimit          = 20
	maxLimit              = 100
	maxBodyBytes          = 4096
	maxNameLength         = 30
	maxMessageLength      = 255
	sseKeepAlive          = 25 * time.Second
	sseBufferSize         = 16
	defaultMaxSSE         = 100
	defaultPostLimit      = 10
	defaultPostWindow     = time.Minute
	defaultAdminLimit     = 5
	defaultAdminWindow    = time.Minute
	defaultMaxSSELifetime = 15 * time.Minute
	headerAdminSecret     = "X-Admin-Secret"
)

type sseEvent struct {
	event string
	data  []byte
}

type Handler struct {
	queries        *database.Queries
	logger         *slog.Logger
	shutdownCtx    context.Context
	sseGuard       *httpx.SSEGuard
	postLimiter    *httpx.RateLimiter
	adminSecret    string
	adminLimiter   *httpx.RateLimiter
	postDisabled   atomic.Bool
	censor         *Censor
	maxSSELifetime time.Duration

	mu   sync.Mutex
	subs map[chan sseEvent]struct{}
}

func NewHandler(db *sql.DB) *Handler {
	return &Handler{
		queries:        database.New(db),
		shutdownCtx:    context.Background(),
		sseGuard:       httpx.NewSSEGuard(defaultMaxSSE),
		postLimiter:    httpx.NewRateLimiter(defaultPostLimit, defaultPostWindow),
		adminLimiter:   httpx.NewRateLimiter(defaultAdminLimit, defaultAdminWindow),
		censor:         NewDefaultCensor(),
		maxSSELifetime: defaultMaxSSELifetime,
		subs:           make(map[chan sseEvent]struct{}),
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

func (h *Handler) SetAdminSecret(secret string) {
	h.adminSecret = secret
}

func (h *Handler) SetAdminLimiter(limiter *httpx.RateLimiter) {
	h.adminLimiter = limiter
}

func (h *Handler) SetPostDisabled(disabled bool) {
	h.postDisabled.Store(disabled)
}

func (h *Handler) SetCensor(c *Censor) {
	h.censor = c
}

func (h *Handler) SetMaxSSELifetime(d time.Duration) {
	h.maxSSELifetime = d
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
	r.With(h.adminLimiter.Middleware).Delete("/{id}", h.deleteMessage)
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
	if h.postDisabled.Load() {
		httpx.WriteError(w, http.StatusServiceUnavailable, "message board is temporarily read-only")
		return
	}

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
	if err := validateMessageBody(body); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, err.Error())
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
			if err := validateName(trimmed); err != nil {
				httpx.WriteError(w, http.StatusBadRequest, err.Error())
				return
			}
			name = sql.NullString{String: h.censor.Censor(trimmed), Valid: true}
		}
	}

	body = h.censor.Censor(body)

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
		h.broadcast("message", payload)
	}

	httpx.WriteJSON(w, http.StatusCreated, msg)
}

func (h *Handler) deleteMessage(w http.ResponseWriter, r *http.Request) {
	provided := r.Header.Get(headerAdminSecret)
	if h.adminSecret == "" || subtle.ConstantTimeCompare([]byte(provided), []byte(h.adminSecret)) != 1 {
		httpx.WriteError(w, http.StatusForbidden, "forbidden")
		return
	}

	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id < 1 {
		httpx.WriteError(w, http.StatusBadRequest, "invalid message id")
		return
	}

	rows, err := h.queries.HideMessage(r.Context(), id)
	if err != nil {
		h.log().Error("failed to hide message", "err", err, "message_id", id)
		httpx.WriteError(w, http.StatusInternalServerError, "failed to delete message")
		return
	}
	if rows == 0 {
		httpx.WriteError(w, http.StatusNotFound, "message not found")
		return
	}

	if payload, err := json.Marshal(struct {
		MessageID int64 `json:"message_id"`
	}{MessageID: id}); err == nil {
		h.broadcast("delete", payload)
	}

	w.WriteHeader(http.StatusNoContent)
}

// StreamMessages streams newly created and deleted message events over Server-Sent Events.
// Mount this outside middleware.Timeout so connections stay open.
func (h *Handler) StreamMessages(w http.ResponseWriter, r *http.Request) {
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
		case ev := <-ch:
			if err := httpx.WriteSSE(w, flusher, func(w http.ResponseWriter) error {
				_, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", ev.event, ev.data)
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

func (h *Handler) subscribe() chan sseEvent {
	ch := make(chan sseEvent, sseBufferSize)
	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()
	return ch
}

func (h *Handler) unsubscribe(ch chan sseEvent) {
	h.mu.Lock()
	delete(h.subs, ch)
	h.mu.Unlock()
}

func (h *Handler) broadcast(event string, payload []byte) {
	ev := sseEvent{event: event, data: payload}
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		select {
		case ch <- ev:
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
