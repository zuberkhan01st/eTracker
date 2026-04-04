package handlers

import (
	"context"
	"fmt"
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

	//Extract email_id
	emailId := r.URL.Path[len("/track/"):]

	//Record the open event
	event := &storage.TrackingEvent{
		ID:        uuid.New().String(),
		EmailId:   emailId,
		Timestamp: time.Now(),
		IP:        httputil.GetClientIP(r),
		UserAgent: r.UserAgent(),
		OpenedAt:  time.Now(),
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	if err := h.storage.RecordOpen(ctx, event); err != nil {
		fmt.Printf("Failed to record open: %v\n", err)

	}

	h.pixel.Serve(w)

}
