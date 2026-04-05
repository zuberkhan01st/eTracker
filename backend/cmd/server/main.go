package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/zuberkhan01st/eTracker/internal/handlers"
	"github.com/zuberkhan01st/eTracker/internal/httputil"
	"github.com/zuberkhan01st/eTracker/internal/middleware"
	"github.com/zuberkhan01st/eTracker/internal/storage"
)

func main() {
	// Command line flags
	var (
		port   = flag.String("port", "8080", "Server port")
		dbPath = flag.String("db", "./tracker.db", "Database path")
		rate   = flag.Int("rate", 100, "Rate limit per minute")
	)
	flag.Parse()

	// Initialize storage
	store, err := storage.NewSQLiteStorage(*dbPath)
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}
	defer store.Close()

	// Create handlers
	trackHandler := handlers.NewTrackHandler(store)
	statsHandler := handlers.NewStatsHandler(store)
	customerHandler := handlers.NewCustomerHandler(store)
	entriesHandler := handlers.NewEntriesHandler(store)
	eventsHandler := handlers.NewEventsHandler(store)
	apiV1Handler := handlers.NewAPIV1Handler(store)

	// Setup router
	mux := http.NewServeMux()
	mux.Handle("/track/", trackHandler)       // /track/{email-id}
	mux.Handle("/stats/", statsHandler)       // /stats/{email-id}
	mux.Handle("/customer", customerHandler)  // /customer
	mux.Handle("/customer/", customerHandler) // /customer/{email}
	mux.Handle("/entries/", entriesHandler)   // /entries/{customer-id}
	mux.Handle("/entries", entriesHandler)    // /entries
	mux.Handle("/events/", eventsHandler)     // /events/{entry-id}
	mux.Handle("/events", eventsHandler)      // /events
	mux.Handle("/api/v1/", apiV1Handler)      // JSON API for web/extension clients
	healthHandler := func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		t := time.Now().UTC()
		httputil.WriteJSON(w, map[string]interface{}{
			"status":  "ok",
			"service": "email-tracker",
			"time":    t,
		})
	}
	mux.HandleFunc("/healthz", healthHandler)
	mux.HandleFunc("/health", healthHandler)

	// Apply middleware chain
	rateLimiter := middleware.NewRateLimiter(*rate, time.Minute)
	allowedOrigins := strings.Split(os.Getenv("ALLOWED_ORIGINS"), ",")
	cors := middleware.NewCORS(allowedOrigins)
	handler := middleware.Logger(
		cors.Handler(
			middleware.RequestIDMiddleware(
				rateLimiter.Limit(mux),
			),
		),
	)

	// Create server with timeouts
	srv := &http.Server{
		Addr:         ":" + *port,
		Handler:      handler,
		ReadTimeout:  5 * time.Second,
		WriteTimeout: 10 * time.Second,
		IdleTimeout:  120 * time.Second,
	}

	// Graceful shutdown
	go func() {
		log.Printf("Server starting on port %s", *port)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("Server failed: %v", err)
		}
	}()

	// Wait for interrupt signal
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	<-quit

	log.Println("Shutting down server...")

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		log.Fatalf("Server forced to shutdown: %v", err)
	}

	log.Println("Server exited properly")
}
