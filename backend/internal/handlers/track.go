package handlers

import (
	"context"
	"log"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"github.com/zuberkhan01st/eTracker/internal/pixel"
	"github.com/zuberkhan01st/eTracker/internal/storage"
)

type TrackHandler struct {
	storage storage.Storage
	pixel   *pixel.Pixel
}

func NewTrackHandler(storage storage.Storage) *TrackHandler {
	return &TrackHandler{
		storage: storage,
		pixel:   pixel.New(),
	}
}

func (h *TrackHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	entryID := r.URL.Path[len("/track/"):]
	if entryID == "" {
		http.Error(w, "missing entry id", http.StatusBadRequest)
		return
	}

	isLikelyPrefetch := httputil.IsLikelyPrefetchRequest(r)

	//Record the open event
	event := &storage.TrackingEvent{
		ID:               uuid.New().String(),
		EntryID:          entryID,
		Timestamp:        time.Now().UTC(),
		IP:               httputil.GetClientIP(r),
		UserAgent:        r.UserAgent(),
		OpenedAt:         time.Now().UTC(),
		IsLikelyPrefetch: isLikelyPrefetch,
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	if err := h.storage.RecordOpen(ctx, event); err != nil {
		log.Printf("failed to record open: %v", err)

	}

	h.pixel.Serve(w)

}
