package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"github.com/zuberkhan01st/eTracker/internal/storage"
)

type APIV1Handler struct {
	storage storage.Storage
}

func NewAPIV1Handler(storage storage.Storage) *APIV1Handler {
	return &APIV1Handler{storage: storage}
}

func (h *APIV1Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Path == "/api/v1/customers/signup":
		h.handleCustomerSignup(w, r)
	case r.URL.Path == "/api/v1/entries":
		h.handleCreateEntry(w, r)
	case strings.HasPrefix(r.URL.Path, "/api/v1/customers/") && strings.HasSuffix(r.URL.Path, "/recent-status"):
		h.handleRecentStatuses(w, r)
	default:
		http.NotFound(w, r)
	}
}

type customerSignupRequest struct {
	Name  string `json:"name"`
	Email string `json:"email"`
}

type customerSignupResponse struct {
	Created  bool             `json:"created"`
	Customer storage.Customer `json:"customer"`
}

func (h *APIV1Handler) handleCustomerSignup(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var payload customerSignupRequest
	if err := decodeJSONBody(r, &payload); err != nil {
		http.Error(w, "invalid JSON payload", http.StatusBadRequest)
		return
	}

	email := strings.TrimSpace(strings.ToLower(payload.Email))
	if email == "" {
		http.Error(w, "email is required", http.StatusBadRequest)
		return
	}

	name := strings.TrimSpace(payload.Name)
	if name == "" {
		name = strings.Split(email, "@")[0]
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	customer, err := h.storage.GetCustomer(ctx, email)
	if err == nil {
		httputil.WriteJSON(w, customerSignupResponse{Created: false, Customer: customer})
		return
	}

	if !isCustomerNotFound(err) {
		http.Error(w, "failed to lookup customer", http.StatusInternalServerError)
		return
	}

	created, err := h.storage.CreateCustomer(ctx, &storage.Customer{
		ID:    uuid.New().String(),
		Name:  name,
		Email: email,
	})
	if err != nil {
		http.Error(w, "failed to create customer", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusCreated)
	httputil.WriteJSON(w, customerSignupResponse{Created: true, Customer: created})
}

type createEntryRequest struct {
	CustomerID string `json:"customer_id"`
	SentTo     string `json:"sent_to"`
}

func (h *APIV1Handler) handleCreateEntry(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var payload createEntryRequest
	if err := decodeJSONBody(r, &payload); err != nil {
		http.Error(w, "invalid JSON payload", http.StatusBadRequest)
		return
	}

	payload.CustomerID = strings.TrimSpace(payload.CustomerID)
	payload.SentTo = strings.TrimSpace(strings.ToLower(payload.SentTo))
	if payload.CustomerID == "" || payload.SentTo == "" {
		http.Error(w, "customer_id and sent_to are required", http.StatusBadRequest)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	entry, err := h.storage.CreateEntry(ctx, &storage.Entry{
		CustomerID: payload.CustomerID,
		SentTo:     payload.SentTo,
	})
	if err != nil {
		http.Error(w, "failed to create entry", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusCreated)
	httputil.WriteJSON(w, entry)
}

type recentStatusResponse struct {
	CustomerID string                 `json:"customer_id"`
	Limit      int                    `json:"limit"`
	Entries    []*storage.EntryStatus `json:"entries"`
}

func (h *APIV1Handler) handleRecentStatuses(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	relative := strings.TrimPrefix(r.URL.Path, "/api/v1/customers/")
	parts := strings.Split(relative, "/")
	if len(parts) != 2 || parts[0] == "" || parts[1] != "recent-status" {
		http.Error(w, "invalid recent-status path", http.StatusBadRequest)
		return
	}

	customerID := parts[0]
	limit := 25
	if rawLimit := r.URL.Query().Get("limit"); rawLimit != "" {
		parsed, err := strconv.Atoi(rawLimit)
		if err != nil || parsed <= 0 {
			http.Error(w, "limit must be a positive integer", http.StatusBadRequest)
			return
		}
		if parsed > 100 {
			parsed = 100
		}
		limit = parsed
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	statuses, err := h.storage.GetRecentEntryStatuses(ctx, customerID, limit)
	if err != nil {
		http.Error(w, "failed to retrieve recent statuses", http.StatusInternalServerError)
		return
	}

	httputil.WriteJSON(w, recentStatusResponse{
		CustomerID: customerID,
		Limit:      limit,
		Entries:    statuses,
	})
}

func decodeJSONBody(r *http.Request, target interface{}) error {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return err
	}

	if decoder.More() {
		return errors.New("request body must contain one JSON object")
	}

	return nil
}

func isCustomerNotFound(err error) bool {
	if err == nil {
		return false
	}

	return strings.Contains(strings.ToLower(err.Error()), "customer not found")
}
