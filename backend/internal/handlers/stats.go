package handlers

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"github.com/zuberkhan01st/eTracker/internal/storage"
)

type StatsHandler struct {
	storage storage.Storage
}

func NewStatsHandler(storage storage.Storage) *StatsHandler {
	return &StatsHandler{storage: storage}
}

func (h *StatsHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	entryID := strings.TrimPrefix(r.URL.Path, "/stats/")
	if entryID == "" {
		http.Error(w, "missing entry id", http.StatusBadRequest)
		return
	}
	stats, err := h.storage.GetStats(ctx, entryID)
	if err != nil {
		http.Error(w, "failed to retrieve stats", http.StatusInternalServerError)
		return
	}

	httputil.WriteJSON(w, stats)

}

