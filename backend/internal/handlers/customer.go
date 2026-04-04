package handlers

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"github.com/zuberkhan01st/eTracker/internal/storage"
)

type CustomerHandler struct {
	storage storage.Storage
}

func NewCustomerHandler(storage storage.Storage) *CustomerHandler {
	return &CustomerHandler{storage: storage}
}

func (h *CustomerHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	switch r.Method {
	case http.MethodPost:
		customer, err := h.storage.CreateCustomer(ctx, &storage.Customer{
			ID:    uuid.New().String(),
			Name:  r.FormValue("name"),
			Email: r.FormValue("email"),
		})
		if err != nil {
			http.Error(w, "failed to create customer", http.StatusInternalServerError)
			return
		}

		httputil.WriteJSON(w, customer)
	case http.MethodGet:
		email := strings.TrimPrefix(r.URL.Path, "/customer/")
		if email == "" {
			http.Error(w, "missing email", http.StatusBadRequest)
			return
		}

		customer, err := h.storage.GetCustomer(ctx, email)
		if err != nil {
			if strings.Contains(err.Error(), "customer not found") || errors.Is(err, http.ErrMissingFile) {
				http.Error(w, "customer not found", http.StatusNotFound)
				return
			}
			http.Error(w, "failed to retrieve customer", http.StatusInternalServerError)
			return
		}

		httputil.WriteJSON(w, customer)
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}