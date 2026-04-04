package storage

import (
	"context"
	"database/sql"
	"fmt"
	_ "github.com/mattn/go-sqlite3"
	"time"

	"github.com/google/uuid"
)

type SQLiteStorage struct {
	db *sql.DB
}

func NewSQLiteStorage(dbPath string) (*SQLiteStorage, error) {
	db, err := sql.Open("sqlite3", dbPath)
	if err != nil {
		return nil, fmt.Errorf("failed to open database: %w", err)
	}

	db.SetMaxOpenConns(25)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(5 * time.Minute)

	//Creating the table if it doesn't exist
	createTableQuery := `
	CREATE TABLE IF NOT EXISTS tracking_events (
			id TEXT PRIMARY KEY,
			customer_id TEXT NOT NULL,
			entry_id TEXT NOT NULL,
			ip TEXT NOT NULL,
			user_agent TEXT NOT NULL,
			opened_at DATETIME NOT NULL,
			is_likely_prefetch INTEGER NOT NULL DEFAULT 0
        );
	CREATE TABLE IF NOT EXISTS entries (
			id TEXT PRIMARY KEY,
			customer_id TEXT NOT NULL,
			sent_at DATETIME NOT NULL,
			sent_to TEXT NOT NULL,
			created_at DATETIME NOT NULL
		);
	CREATE TABLE IF NOT EXISTS customers (
			id TEXT PRIMARY KEY,
			name TEXT NOT NULL,
			email TEXT NOT NULL,
			created_at DATETIME NOT NULL
		);

		CREATE INDEX IF NOT EXISTS idx_email_id ON tracking_events(entry_id);
		CREATE INDEX IF NOT EXISTS idx_opened_at ON tracking_events(opened_at);
		CREATE INDEX IF NOT EXISTS idx_email_id_entries ON entries(customer_id);
		CREATE INDEX IF NOT EXISTS idx_email_id_customers ON customers(email);

	`

	if _, err := db.Exec(createTableQuery); err != nil {
		return nil, fmt.Errorf("failed to create table: %w", err)
	}

	return &SQLiteStorage{db: db}, nil
}

func (s *SQLiteStorage) CreateCustomer(ctx context.Context, customer *Customer) (Customer, error) {
	if customer == nil {
		return Customer{}, fmt.Errorf("customer is nil")
	}
	if customer.ID == "" {
		customer.ID = uuid.New().String()
	}
	customer.CreatedAt = time.Now().UTC()

	insertQuery := `
	INSERT INTO customers (id, name, email, created_at)
	VALUES (?, ?, ?, ?);
	`

	if _, err := s.db.ExecContext(ctx, insertQuery, customer.ID, customer.Name, customer.Email, customer.CreatedAt); err != nil {
		return Customer{}, fmt.Errorf("failed to create customer: %w", err)
	}

	return *customer, nil
}

func (s *SQLiteStorage) CreateEntry(ctx context.Context, entry *Entry) (Entry, error) {
	if entry == nil {
		return Entry{}, fmt.Errorf("entry is nil")
	}
	if entry.ID == "" {
		entry.ID = uuid.New().String()
	}
	entry.CreatedAt = time.Now().UTC()
	if entry.SentAt.IsZero() {
		entry.SentAt = entry.CreatedAt
	}

	insertQuery := `
	INSERT INTO entries (id, customer_id, sent_at, sent_to, created_at)
	VALUES (?, ?, ?, ?, ?);
	`

	if _, err := s.db.ExecContext(ctx, insertQuery, entry.ID, entry.CustomerID, entry.SentAt, entry.SentTo, entry.CreatedAt); err != nil {
		return Entry{}, fmt.Errorf("failed to create entry: %w", err)
	}

	return *entry, nil
}

func (s *SQLiteStorage) GetCustomer(ctx context.Context, email string) (Customer, error) {
	query := `
		SELECT * FROM customers
		WHERE email = ?;
	`

	row := s.db.QueryRowContext(ctx, query, email)
	var customer Customer
	if err := row.Scan(&customer.ID, &customer.Name, &customer.Email, &customer.CreatedAt); err != nil {
		if err == sql.ErrNoRows {
			return customer, fmt.Errorf("customer not found: %w", err)
		}
		return customer, fmt.Errorf("failed to scan customer: %w", err)
	}
	return customer, nil

}

func (s *SQLiteStorage) RecordOpen(ctx context.Context, event *TrackingEvent) error {
	if event == nil {
		return fmt.Errorf("event is nil")
	}
	if event.ID == "" {
		event.ID = uuid.New().String()
	}
	if event.OpenedAt.IsZero() {
		event.OpenedAt = time.Now().UTC()
	}

	insertQuery := `
	INSERT INTO tracking_events (id, customer_id, entry_id, ip, user_agent, opened_at, is_likely_prefetch)
	VALUES (?, ?, ?, ?, ?, ?, ?);
	`

	if _, err := s.db.ExecContext(ctx, insertQuery, event.ID, event.CustomerID, event.EntryID, event.IP, event.UserAgent, event.OpenedAt, event.IsLikelyPrefetch); err != nil {
		return fmt.Errorf("failed to record entry: %w", err)
	}

	return nil
}

func (s *SQLiteStorage) GetStats(ctx context.Context, entryID string) (stats Stats, err error) {
	query := `
		SELECT
			COUNT(*) AS total_opens,
			COUNT(DISTINCT COALESCE(ip, '') || '|' || COALESCE(user_agent, '')) AS unique_openers,
			COALESCE(SUM(CASE WHEN is_likely_prefetch = 1 THEN 1 ELSE 0 END), 0) AS likely_prefetch_opens,
			COALESCE(MAX(unixepoch(opened_at)), 0) AS last_open_unix
		FROM tracking_events
		WHERE entry_id = ?;
	`

	row := s.db.QueryRowContext(ctx, query, entryID)
	var lastOpenUnix int64

	if err := row.Scan(&stats.TotalOpens, &stats.UniqueOpeners, &stats.LikelyPrefetchOpens, &lastOpenUnix); err != nil {
		return stats, fmt.Errorf("failed to get stats: %w", err)
	}

	if lastOpenUnix > 0 {
		stats.LastOpen = time.Unix(lastOpenUnix, 0).UTC()
	}

	return stats, nil
}

func (s *SQLiteStorage) GetOpens(ctx context.Context, entryID string) ([]*TrackingEvent, error) {
	query := `SELECT id, customer_id, entry_id, ip, user_agent, opened_at, is_likely_prefetch FROM tracking_events WHERE entry_id = ?;`

	rows, err := s.db.QueryContext(ctx, query, entryID)
	if err != nil {
		return nil, fmt.Errorf("failed to get opens: %w", err)
	}
	defer rows.Close()

	var events []*TrackingEvent
	for rows.Next() {
		var event TrackingEvent
		var likelyPrefetch int
		if err := rows.Scan(&event.ID, &event.CustomerID, &event.EntryID, &event.IP, &event.UserAgent, &event.OpenedAt, &likelyPrefetch); err != nil {
			return nil, fmt.Errorf("failed to scan row: %w", err)
		}
		event.IsLikelyPrefetch = likelyPrefetch == 1
		events = append(events, &event)
	}

	return events, nil
}

func (s *SQLiteStorage) GetEntries(ctx context.Context, customerID string) ([]*Entry, error) {
	query := `SELECT id, customer_id, sent_at, sent_to, created_at FROM entries WHERE customer_id = ? ORDER BY created_at DESC;`

	rows, err := s.db.QueryContext(ctx, query, customerID)
	if err != nil {
		return nil, fmt.Errorf("failed to get entries: %w", err)
	}
	defer rows.Close()

	var entries []*Entry
	for rows.Next() {
		var entry Entry
		if err := rows.Scan(&entry.ID, &entry.CustomerID, &entry.SentAt, &entry.SentTo, &entry.CreatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan entry row: %w", err)
		}
		entries = append(entries, &entry)
	}

	return entries, nil
}

func (s *SQLiteStorage) Close() error {
	return s.db.Close()
}
