# eTracker

eTracker is an email tracking platform with three parts:

- a Go backend API for tracking events and status aggregation
- a Next.js frontend for dashboard-style views
- a Chrome extension for Gmail compose/send integration and in-mail status signals

## Architecture

- Backend: Go HTTP server + SQLite storage
- Frontend: Next.js App Router (TypeScript)
- Extension: Manifest V3 service worker, content script, and Gmail page injection

## Repository Layout

```text
backend/     Go API server and tracking logic
frontend/    Next.js web app
extension/   Chrome extension (Gmail integration)
```

## Prerequisites

- Go 1.22+
- Node.js 20+
- npm (or pnpm/yarn if preferred)
- Google Chrome (for extension testing)

## Quick Start

### 1. Start backend

```bash
cd backend
make dev
```

Default local backend:

- API base URL: http://127.0.0.1:8080
- Health check: http://127.0.0.1:8080/healthz

### 2. Start frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs on http://localhost:3000 by default.

### 3. Load extension

1. Open `chrome://extensions`
2. Enable Developer mode
3. Click Load unpacked
4. Select the `extension` folder

## Environment and Configuration

### Backend

Backend runtime flags:

- `-port` (default `8080`)
- `-db` (default `./tracker.db`)
- `-rate` (default `100` requests/min)

Backend CORS is driven by `ALLOWED_ORIGINS`.

Example:

```bash
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

Additional env samples are in [backend/.env.example](backend/.env.example).

## API Summary

Primary endpoints used by frontend/extension:

- `POST /api/v1/customers/signup`
- `POST /api/v1/entries`
- `GET /api/v1/customers/{customerId}/recent-status?limit=20`
- `GET /track/{entryId}`

Operational endpoints:

- `GET /health`
- `GET /healthz`

## Development Workflow

### Backend

```bash
cd backend
make fmt
make vet
make test
make build
```

### Frontend

```bash
cd frontend
npm run lint
npm run build
```

### Extension

- Reload from `chrome://extensions` after any file changes
- Validate behavior in Gmail Sent/Compose flows

## Production Notes

- Use a production-ready DB and persistence strategy (SQLite is ideal for local/dev)
- Configure strict allowed origins and deployment-specific backend URLs
- Add monitoring around tracking event volume and API latency
- Add automated CI checks for backend tests and frontend lint/build

## Documentation

- Extension-specific notes: [extension/README.md](extension/README.md)
- Frontend baseline docs: [frontend/README.md](frontend/README.md)

## License

Define and add a project license file before external distribution.
