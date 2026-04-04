package storage

import (
	"context"
	"database/sql"
	"fmt"
	"github.com/google/uuid"
	_ "github.com/mattn/go-sqlite3"
	"time"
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
            email_id TEXT NOT NULL,
            ip TEXT NOT NULL,
            user_agent TEXT NOT NULL,
            opened_at DATETIME NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_email_id ON tracking_events(email_id);
        CREATE INDEX IF NOT EXISTS idx_opened_at ON tracking_events(opened_at);

	`

	if _, err := db.Exec(createTableQuery); err != nil {
		return nil, fmt.Errorf("failed to create table: %w", err)
	}

	return &SQLiteStorage{db: db}, nil
}

func (s *SQLiteStorage) RecordOpen(ctx context.Context, event *TrackingEvent) error {
	//Generating a unique ID for the event
	id := uuid.New().String()

	//Insertion query
	insertQuery := `
	INSERT INTO tracking_events (id, email_id, ip, user_agent, opened_at)
	VALUES (?, ?, ?, ?, ?);
	`

	if _, err := s.db.Exec(insertQuery, id, event.EmailId, event.IP, event.UserAgent, event.OpenedAt); err != nil {
		return fmt.Errorf("failed to recordEntry: %w", err)
	}

	return nil
}

func (s *SQLiteStorage) GetStats(ctx context.Context, emailId string) (stats Stats, err error) {
	query := `
		SELECT
			COUNT(*) AS total_opens,
			COUNT(DISTINCT email_id) AS unique_emails,
			COALESCE(MAX(unixepoch(opened_at)), 0) AS last_open_unix
		FROM tracking_events
		WHERE email_id = ?;
	`

	row := s.db.QueryRowContext(ctx, query, emailId)
	var lastOpenUnix int64

	if err := row.Scan(&stats.TotalOpens, &stats.UniqueEmails, &lastOpenUnix); err != nil {
		return stats, fmt.Errorf("failed to get stats: %w", err)
	}

	if lastOpenUnix > 0 {
		stats.LastOpen = time.Unix(lastOpenUnix, 0).UTC()
	}

	return stats, nil
}

func (s *SQLiteStorage) GetOpens(ctx context.Context, emailId string) ([]*TrackingEvent, error) {
	query := `SELECT id, email_id, ip, user_agent, opened_at FROM tracking_events WHERE email_id = ?;`

	rows, err := s.db.QueryContext(ctx, query, emailId)
	if err != nil {
		return nil, fmt.Errorf("failed to get opens: %w", err)
	}
	defer rows.Close()

	var events []*TrackingEvent
	for rows.Next() {
		var event TrackingEvent
		if err := rows.Scan(&event.ID, &event.EmailId, &event.IP, &event.UserAgent, &event.OpenedAt); err != nil {
			return nil, fmt.Errorf("failed to scan row: %w", err)
		}
		events = append(events, &event)
	}

	return events, nil
}

func (s *SQLiteStorage) Close() error {
	return s.db.Close()
}
