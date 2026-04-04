package storage

import (
	"context"
	"time"
)

type TrackingEvent struct {
	ID        string    `json:"id"`
	EmailId   string    `json:"email_id"`
	Timestamp time.Time `json:"timestamp"`
	UserAgent string    `json:"user_agent"`
	IP        string    `json:"ip"`
	OpenedAt  time.Time `json:"opened_at"`
}

type Stats struct {
	TotalOpens   int       `json:"total_opens"`
	UniqueEmails int       `json:"unique_emails"`
	LastOpen     time.Time `json:"last_open"`
}

type Storage interface {
	RecordOpen(ctx context.Context, event *TrackingEvent) error

	GetStats(ctx context.Context, emailId string) (stats Stats, err error)

	// GetOpens retrieves all opens for an email
	GetOpens(ctx context.Context, emailID string) ([]*TrackingEvent, error)

	// Close releases any resources held by the storage implementation
	Close() error
}
