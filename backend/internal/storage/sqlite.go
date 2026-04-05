package storage

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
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

	if err := migrateTrackingEventsSchema(db); err != nil {
		return nil, fmt.Errorf("failed to migrate tracking_events schema: %w", err)
	}

	return &SQLiteStorage{db: db}, nil
}

func migrateTrackingEventsSchema(db *sql.DB) error {
	columns, err := getTableColumns(db, "tracking_events")
	if err != nil {
		return err
	}

	hasEmailID := hasColumn(columns, "email_id")

	if !hasColumn(columns, "entry_id") {
		if _, err := db.Exec(`ALTER TABLE tracking_events ADD COLUMN entry_id TEXT NOT NULL DEFAULT ''`); err != nil {
			return fmt.Errorf("add entry_id column: %w", err)
		}
	}

	if !hasColumn(columns, "customer_id") {
		if _, err := db.Exec(`ALTER TABLE tracking_events ADD COLUMN customer_id TEXT NOT NULL DEFAULT ''`); err != nil {
			return fmt.Errorf("add customer_id column: %w", err)
		}
	}

	if !hasColumn(columns, "is_likely_prefetch") {
		if _, err := db.Exec(`ALTER TABLE tracking_events ADD COLUMN is_likely_prefetch INTEGER NOT NULL DEFAULT 0`); err != nil {
			return fmt.Errorf("add is_likely_prefetch column: %w", err)
		}
	}

	if !hasColumn(columns, "email_id") {
		if _, err := db.Exec(`ALTER TABLE tracking_events ADD COLUMN email_id TEXT NOT NULL DEFAULT ''`); err != nil {
			return fmt.Errorf("add email_id column: %w", err)
		}
	}

	if hasEmailID {
		if _, err := db.Exec(`
			UPDATE tracking_events
			SET entry_id = email_id
			WHERE (entry_id IS NULL OR entry_id = '') AND email_id IS NOT NULL;
		`); err != nil {
			return fmt.Errorf("backfill entry_id from email_id: %w", err)
		}
	}

	if _, err := db.Exec(`
		UPDATE tracking_events
		SET email_id = entry_id
		WHERE (email_id IS NULL OR email_id = '') AND entry_id IS NOT NULL;
	`); err != nil {
		return fmt.Errorf("backfill email_id from entry_id: %w", err)
	}

	if _, err := db.Exec(`
		UPDATE tracking_events
		SET customer_id = ''
		WHERE customer_id IS NULL;
	`); err != nil {
		return fmt.Errorf("normalize customer_id values: %w", err)
	}

	if _, err := db.Exec(`
		UPDATE tracking_events
		SET is_likely_prefetch = 0
		WHERE is_likely_prefetch IS NULL;
	`); err != nil {
		return fmt.Errorf("normalize is_likely_prefetch values: %w", err)
	}

	if _, err := db.Exec(`CREATE INDEX IF NOT EXISTS idx_entry_id ON tracking_events(entry_id);`); err != nil {
		return fmt.Errorf("create idx_entry_id: %w", err)
	}

	return nil
}

func getTableColumns(db *sql.DB, tableName string) ([]string, error) {
	rows, err := db.Query(fmt.Sprintf("PRAGMA table_info(%s);", tableName))
	if err != nil {
		return nil, fmt.Errorf("query table info for %s: %w", tableName, err)
	}
	defer rows.Close()

	var columns []string
	for rows.Next() {
		var cid int
		var name string
		var dataType string
		var notNull int
		var defaultValue sql.NullString
		var pk int

		if err := rows.Scan(&cid, &name, &dataType, &notNull, &defaultValue, &pk); err != nil {
			return nil, fmt.Errorf("scan table info row: %w", err)
		}

		columns = append(columns, name)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate table info rows: %w", err)
	}

	return columns, nil
}

func hasColumn(columns []string, target string) bool {
	for _, column := range columns {
		if strings.EqualFold(column, target) {
			return true
		}
	}

	return false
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
	INSERT INTO tracking_events (id, customer_id, entry_id, email_id, ip, user_agent, opened_at, is_likely_prefetch)
	VALUES (?, ?, ?, ?, ?, ?, ?, ?);
	`

	if _, err := s.db.ExecContext(ctx, insertQuery, event.ID, event.CustomerID, event.EntryID, event.EntryID, event.IP, event.UserAgent, event.OpenedAt, event.IsLikelyPrefetch); err != nil {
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

func (s *SQLiteStorage) GetRecentEntryStatuses(ctx context.Context, customerID string, limit int) ([]*EntryStatus, error) {
	if limit <= 0 {
		limit = 25
	}

	query := `
		SELECT
			e.id,
			e.customer_id,
			e.sent_to,
			e.created_at,
			COALESCE(COUNT(te.id), 0) AS total_opens,
			COALESCE(MAX(unixepoch(te.opened_at)), 0) AS last_open_unix,
			COALESCE((
				SELECT te2.id
				FROM tracking_events te2
				WHERE te2.entry_id = e.id
				ORDER BY te2.opened_at DESC
				LIMIT 1
			), '') AS latest_event_id
		FROM entries e
		LEFT JOIN tracking_events te ON te.entry_id = e.id
		WHERE e.customer_id = ?
		GROUP BY e.id, e.customer_id, e.sent_to, e.created_at
		ORDER BY e.created_at DESC
		LIMIT ?;
	`

	rows, err := s.db.QueryContext(ctx, query, customerID, limit)
	if err != nil {
		return nil, fmt.Errorf("failed to get recent entry statuses: %w", err)
	}
	defer rows.Close()

	var statuses []*EntryStatus
	for rows.Next() {
		var status EntryStatus
		var lastOpenUnix int64

		if err := rows.Scan(
			&status.EntryID,
			&status.CustomerID,
			&status.SentTo,
			&status.CreatedAt,
			&status.TotalOpens,
			&lastOpenUnix,
			&status.LatestEventID,
		); err != nil {
			return nil, fmt.Errorf("failed to scan recent entry status row: %w", err)
		}

		status.HasOpen = status.TotalOpens > 0
		if lastOpenUnix > 0 {
			status.LastOpen = time.Unix(lastOpenUnix, 0).UTC()
		}

		statuses = append(statuses, &status)
	}

	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("failed iterating recent entry statuses rows: %w", err)
	}

	return statuses, nil
}

func (s *SQLiteStorage) Close() error {
	return s.db.Close()
}
