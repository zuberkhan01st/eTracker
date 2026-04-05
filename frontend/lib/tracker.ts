export type Customer = {
  id: string;
  name: string;
  email: string;
  created_at: string;
};

export type Entry = {
  id: string;
  customer_id: string;
  sent_at: string;
  sent_to: string;
  created_at: string;
};

export type Stats = {
  total_opens: number;
  unique_openers: number;
  likely_prefetch_opens: number;
  last_open: string;
};

export type TrackingEvent = {
  id: string;
  customer_id: string;
  entry_id: string;
  timestamp: string;
  user_agent: string;
  ip: string;
  opened_at: string;
  is_likely_prefetch: boolean;
};

export type EntrySnapshot = {
  entry: Entry;
  stats: Stats;
  events: TrackingEvent[];
};

export type HealthResponse = {
  status: string;
  service?: string;
  time?: string;
};

export const API_PREFIX = "/api/backend";
export const TRACKING_ORIGIN = process.env.NEXT_PUBLIC_BACKEND_ORIGIN ?? "http://127.0.0.1:8080";

const STORAGE_KEYS = {
  activeCustomer: "etracker.activeCustomer",
  selectedEntryId: "etracker.selectedEntryId",
} as const;

export function formatDateTime(value?: string | null) {
  if (!value) {
    return "Never";
  }

  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Request failed with status ${response.status}`);
  }

  return (await response.json()) as T;
}

export async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_PREFIX}${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
    },
  });

  return readJson<T>(response);
}

export async function ensureCustomer(name: string, email: string): Promise<Customer> {
  const normalizedEmail = email.trim().toLowerCase();
  const encodedEmail = encodeURIComponent(normalizedEmail);
  const lookup = await fetch(`${API_PREFIX}/customer/${encodedEmail}`);

  if (lookup.ok) {
    return (await lookup.json()) as Customer;
  }

  if (lookup.status !== 404) {
    const text = await lookup.text();
    throw new Error(text || "Unable to look up customer");
  }

  const payload = new URLSearchParams({
    name: name.trim() || normalizedEmail.split("@")[0],
    email: normalizedEmail,
  });

  const created = await fetch(`${API_PREFIX}/customer/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: payload.toString(),
  });

  return readJson<Customer>(created);
}

export async function createEntry(customerId: string, sentTo: string): Promise<Entry> {
  const payload = new URLSearchParams({
    customer_id: customerId,
    sent_to: sentTo,
  });

  const created = await fetch(`${API_PREFIX}/entries/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: payload.toString(),
  });

  return readJson<Entry>(created);
}

export async function getEntrySnapshot(entry: Entry): Promise<EntrySnapshot> {
  const [stats, events] = await Promise.all([
    fetchJson<Stats>(`/stats/${encodeURIComponent(entry.id)}`),
    fetchJson<TrackingEvent[] | null>(`/events/${encodeURIComponent(entry.id)}`),
  ]);

  return { entry, stats, events: events ?? [] };
}

export async function getCustomerSnapshots(customerId: string): Promise<EntrySnapshot[]> {
  const loadedEntries = await fetchJson<Entry[] | null>(`/entries/${encodeURIComponent(customerId)}`);
  return Promise.all((loadedEntries ?? []).map((entry) => getEntrySnapshot(entry)));
}

export async function checkBackendHealth(): Promise<HealthResponse> {
  const primary = await fetch(`${API_PREFIX}/healthz`);
  if (primary.ok) {
    return readJson<HealthResponse>(primary);
  }

  if (primary.status !== 404) {
    const text = await primary.text();
    throw new Error(text || "Backend health check failed");
  }

  const fallback = await fetch(`${API_PREFIX}/health`);
  return readJson<HealthResponse>(fallback);
}

export async function simulateTrackOpen(entryId: string): Promise<void> {
  const response = await fetch(`${API_PREFIX}/track/${encodeURIComponent(entryId)}`);
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || "Failed to simulate track open");
  }
}

export function buildMockEmailHtml(recipientEmail: string, entryId: string): string {
  const pixelUrl = `${TRACKING_ORIGIN}/track/${entryId}`;
  return [
    "<html>",
    "  <body style=\"font-family: Arial, sans-serif; color: #0f172a;\">",
    `    <h2>Hello ${recipientEmail},</h2>`,
    "    <p>This is a mock tracked email generated from the dashboard.</p>",
    "    <p>When this email is opened, the pixel below will notify the tracker.</p>",
    `    <img src=\"${pixelUrl}\" width=\"1\" height=\"1\" alt=\"\" />`,
    "  </body>",
    "</html>",
  ].join("\n");
}

export function saveActiveCustomer(customer: Customer | null) {
  if (typeof window === "undefined") {
    return;
  }

  if (!customer) {
    window.localStorage.removeItem(STORAGE_KEYS.activeCustomer);
    return;
  }

  window.localStorage.setItem(STORAGE_KEYS.activeCustomer, JSON.stringify(customer));
}

export function loadActiveCustomer(): Customer | null {
  if (typeof window === "undefined") {
    return null;
  }

  const raw = window.localStorage.getItem(STORAGE_KEYS.activeCustomer);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as Customer;
  } catch {
    return null;
  }
}

export function saveSelectedEntryId(entryId: string) {
  if (typeof window === "undefined") {
    return;
  }

  window.localStorage.setItem(STORAGE_KEYS.selectedEntryId, entryId);
}

export function loadSelectedEntryId(): string {
  if (typeof window === "undefined") {
    return "";
  }

  return window.localStorage.getItem(STORAGE_KEYS.selectedEntryId) ?? "";
}
