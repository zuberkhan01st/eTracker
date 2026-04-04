package handlers

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"github.com/zuberkhan01st/eTracker/internal/storage"
)

type EntriesHandler struct {
	storage storage.Storage
}

func NewEntriesHandler(storage storage.Storage) *EntriesHandler {
	return &EntriesHandler{storage: storage}
}

func (h *EntriesHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	trimmedPath := strings.TrimPrefix(r.URL.Path, "/entries/")

	switch r.Method {
	case http.MethodGet:
		if trimmedPath == "" {
			http.Error(w, "missing customer id", http.StatusBadRequest)
			return
		}

		entries, err := h.storage.GetEntries(ctx, trimmedPath)
		if err != nil {
			http.Error(w, "failed to retrieve entries", http.StatusInternalServerError)
			return
		}

		httputil.WriteJSON(w, entries)
	case http.MethodPost:
		if err := r.ParseForm(); err != nil {
			http.Error(w, "failed to parse form", http.StatusBadRequest)
			return
		}

		entry, err := h.storage.CreateEntry(ctx, &storage.Entry{
			CustomerID: r.FormValue("customer_id"),
			SentTo:     r.FormValue("sent_to"),
		})
		if err != nil {
			http.Error(w, "failed to create entry", http.StatusInternalServerError)
			return
		}

		httputil.WriteJSON(w, entry)
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}