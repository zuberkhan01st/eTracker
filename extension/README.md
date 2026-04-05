# eTracker Chrome Extension (Starter)

This extension is a lightweight client for the new JSON v1 backend APIs.

## What it does now

- Signs up or resolves a customer once (signup flow)
- Calls recent status endpoint for that customer
- Shows Gmail-style status cue:
  - `✓✓` means opens exist for the entry (`has_open = true`)
  - `•` means no opens yet

## APIs used

- `POST /api/v1/customers/signup`
- `GET /api/v1/customers/{customer_id}/recent-status?limit=20`

## Load in Chrome

1. Open `chrome://extensions`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select the `extension` folder

## Backend setup

Run backend with extension/browser origins allowed:

```bash
ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000 go run ./cmd/server
```

The middleware also allows `chrome-extension://*` origins.

## Next steps for Gmail integration

1. Add a content script to parse Gmail message list rows and recipient addresses.
2. Map recipient/thread metadata to your entry IDs.
3. Request recent statuses and inject `✓✓` icon in Gmail UI.
4. Add debounce and DOM mutation observers for Gmail dynamic renders.
