package storage

import (
	"context"
	"time"
)

type TrackingEvent struct {
	ID               string    `json:"id"`
	CustomerID       string    `json:"customer_id"`
	EntryID          string    `json:"entry_id"`
	Timestamp        time.Time `json:"timestamp"`
	UserAgent        string    `json:"user_agent"`
	IP               string    `json:"ip"`
	OpenedAt         time.Time `json:"opened_at"`
	IsLikelyPrefetch bool      `json:"is_likely_prefetch"`
}

type Entry struct {
	ID         string    `json:"id"`
	CustomerID string    `json:"customer_id"`
	SentAt     time.Time `json:"sent_at"`
	SentTo     string    `json:"sent_to"`
	CreatedAt  time.Time `json:"created_at"`
}

type Customer struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Email     string    `json:"email"`
	CreatedAt time.Time `json:"created_at"`
}

type Stats struct {
	TotalOpens          int       `json:"total_opens"`
	UniqueOpeners       int       `json:"unique_openers"`
	LikelyPrefetchOpens int       `json:"likely_prefetch_opens"`
	LastOpen            time.Time `json:"last_open"`
}

type EntryStatus struct {
	EntryID        string    `json:"entry_id"`
	CustomerID     string    `json:"customer_id"`
	SentTo         string    `json:"sent_to"`
	CreatedAt      time.Time `json:"created_at"`
	TotalOpens     int       `json:"total_opens"`
	HasOpen        bool      `json:"has_open"`
	LastOpen       time.Time `json:"last_open"`
	LatestEventID  string    `json:"latest_event_id"`
	LastOpenedUnix int64     `json:"-"`
}

type Storage interface {
	RecordOpen(ctx context.Context, event *TrackingEvent) error
	GetStats(ctx context.Context, entryID string) (Stats, error)
	GetOpens(ctx context.Context, entryID string) ([]*TrackingEvent, error)
	GetEntries(ctx context.Context, customerID string) ([]*Entry, error)
	CreateEntry(ctx context.Context, entry *Entry) (Entry, error)
	CreateCustomer(ctx context.Context, customer *Customer) (Customer, error)
	GetCustomer(ctx context.Context, email string) (Customer, error)
	GetRecentEntryStatuses(ctx context.Context, customerID string, limit int) ([]*EntryStatus, error)
	Close() error
}
