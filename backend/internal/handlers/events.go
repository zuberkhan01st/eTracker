package handlers

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"github.com/zuberkhan01st/eTracker/internal/storage"
)

type EventsHandler struct {
	storage storage.Storage
}

func NewEventsHandler(storage storage.Storage) *EventsHandler {
	return &EventsHandler{storage: storage}
}

func (h *EventsHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	entryID := strings.TrimPrefix(r.URL.Path, "/events/")
	if entryID == "" {
		http.Error(w, "missing entry id", http.StatusBadRequest)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	events, err := h.storage.GetOpens(ctx, entryID)
	if err != nil {
		http.Error(w, "failed to retrieve events", http.StatusInternalServerError)
		return
	}

	httputil.WriteJSON(w, events)
}