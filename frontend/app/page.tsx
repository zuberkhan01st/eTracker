"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";

import {
  API_PREFIX,
  TRACKING_ORIGIN,
  buildMockEmailHtml,
  checkBackendHealth,
  createEntry,
  ensureCustomer,
  formatDateTime,
  getCustomerSnapshots,
  simulateTrackOpen,
  type HealthResponse,
  loadActiveCustomer,
  loadSelectedEntryId,
  saveActiveCustomer,
  saveSelectedEntryId,
  type Customer,
  type EntrySnapshot,
} from "@/lib/tracker";

function StatCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4 shadow-[0_16px_60px_rgba(0,0,0,0.24)] backdrop-blur-sm">
      <div className="text-xs uppercase tracking-[0.28em] text-sky-200/65">{label}</div>
      <div className="mt-3 text-2xl font-semibold text-white">{value}</div>
      {detail ? <div className="mt-2 text-sm text-slate-300">{detail}</div> : null}
    </div>
  );
}

function Badge({ children, tone = "neutral" }: { children: string; tone?: "neutral" | "good" | "warn" }) {
  const classes =
    tone === "good"
      ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-100"
      : tone === "warn"
        ? "border-amber-400/30 bg-amber-400/10 text-amber-100"
        : "border-white/10 bg-white/5 text-slate-200";

  return <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-medium ${classes}`}>{children}</span>;
}

export default function Home() {
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [entries, setEntries] = useState<EntrySnapshot[]>([]);
  const [selectedEntryId, setSelectedEntryId] = useState<string>("");
  const [loadingCustomer, setLoadingCustomer] = useState(false);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadingEntry, setLoadingEntry] = useState(false);
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState("");
  const [healthLoading, setHealthLoading] = useState(false);
  const [simulatingOpen, setSimulatingOpen] = useState(false);
  const [copiedTrackUrl, setCopiedTrackUrl] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const selectedEntry = entries.find((item) => item.entry.id === selectedEntryId) ?? entries[0] ?? null;

  const summary = useMemo(() => {
    const totalOpens = entries.reduce((sum, item) => sum + item.stats.total_opens, 0);
    const prefetched = entries.reduce((sum, item) => sum + item.stats.likely_prefetch_opens, 0);
    const uniqueOpeners = entries.reduce((sum, item) => sum + item.stats.unique_openers, 0);
    const latest = entries
      .map((item) => item.stats.last_open)
      .filter(Boolean)
      .sort()
      .at(-1);

    return {
      totalOpens,
      prefetched,
      uniqueOpeners,
      latest,
    };
  }, [entries]);

  const recentEvents = useMemo(() => {
    return entries
      .flatMap((item) => (item.events ?? []).map((event) => ({ ...event, entry: item.entry })))
      .sort((left, right) => new Date(right.opened_at).getTime() - new Date(left.opened_at).getTime())
      .slice(0, 10);
  }, [entries]);

  const mockEmailHtml = useMemo(() => {
    if (!selectedEntry) {
      return "";
    }

    return buildMockEmailHtml(selectedEntry.entry.sent_to, selectedEntry.entry.id);
  }, [selectedEntry]);

  async function refreshHealth() {
    setHealthLoading(true);
    try {
      const data = await checkBackendHealth();
      setHealth(data);
      setHealthError("");
    } catch (exception) {
      setHealth(null);
      setHealthError(exception instanceof Error ? exception.message : "Health check failed");
    } finally {
      setHealthLoading(false);
    }
  }

  useEffect(() => {
    const persistedCustomer = loadActiveCustomer();
    const persistedEntry = loadSelectedEntryId();

    void refreshHealth();

    if (!persistedCustomer) {
      return;
    }

    setCustomer(persistedCustomer);
    setCustomerName(persistedCustomer.name);
    setCustomerEmail(persistedCustomer.email);
    if (persistedEntry) {
      setSelectedEntryId(persistedEntry);
    }

    void loadOverview(persistedCustomer.id, persistedEntry || undefined);
  }, []);

  useEffect(() => {
    saveActiveCustomer(customer);
  }, [customer]);

  useEffect(() => {
    if (selectedEntryId) {
      saveSelectedEntryId(selectedEntryId);
    }
  }, [selectedEntryId]);

  useEffect(() => {
    if (!autoRefresh || !customer) {
      return;
    }

    const id = window.setInterval(() => {
      void loadOverview(customer.id);
    }, 15000);

    return () => {
      window.clearInterval(id);
    };
  }, [autoRefresh, customer]);

  async function loadOverview(customerId: string, preferredEntryId?: string) {
    setLoadingOverview(true);
    setError("");

    try {
      const snapshots = await getCustomerSnapshots(customerId);

      setEntries(snapshots);
      let resolvedEntryId = "";
      setSelectedEntryId((current) => {
        if (preferredEntryId && snapshots.some((item) => item.entry.id === preferredEntryId)) {
          resolvedEntryId = preferredEntryId;
          return preferredEntryId;
        }

        if (current && snapshots.some((item) => item.entry.id === current)) {
          resolvedEntryId = current;
          return current;
        }

        resolvedEntryId = snapshots[0]?.entry.id ?? "";
        return resolvedEntryId;
      });
      saveSelectedEntryId(resolvedEntryId);

      if (snapshots.length > 0) {
        setMessage(`Loaded ${snapshots.length} tracked entr${snapshots.length === 1 ? "y" : "ies"} for ${customerId}.`);
      } else {
        setMessage("Customer is ready. Create the first tracking entry to start collecting opens.");
      }
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Failed to load dashboard data");
    } finally {
      setLoadingOverview(false);
    }
  }

  async function handleCustomerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoadingCustomer(true);
    setError("");
    setMessage("");

    try {
      const foundCustomer = await ensureCustomer(customerName, customerEmail);
      setCustomer(foundCustomer);
      saveActiveCustomer(foundCustomer);
      await loadOverview(foundCustomer.id);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Unable to create or load customer");
    } finally {
      setLoadingCustomer(false);
    }
  }

  async function handleEntrySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!customer) {
      setError("Load a customer first.");
      return;
    }

    setLoadingEntry(true);
    setError("");

    try {
      const createdEntry = await createEntry(customer.id, recipientEmail.trim());
      setRecipientEmail("");
      await loadOverview(customer.id, createdEntry.id);
      setMessage(`Created tracking entry for ${createdEntry.sent_to}.`);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Unable to create entry");
    } finally {
      setLoadingEntry(false);
    }
  }

  async function handleSimulateOpen() {
    if (!selectedEntry || !customer) {
      return;
    }

    setSimulatingOpen(true);
    setError("");

    try {
      await simulateTrackOpen(selectedEntry.entry.id);
      await loadOverview(customer.id, selectedEntry.entry.id);
      setMessage("Simulated one tracking open using the backend track endpoint.");
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Failed to simulate open");
    } finally {
      setSimulatingOpen(false);
    }
  }

  async function handleCopyTrackingUrl() {
    if (!selectedEntry) {
      return;
    }

    try {
      const url = `${TRACKING_ORIGIN}/track/${selectedEntry.entry.id}`;
      await navigator.clipboard.writeText(url);
      setCopiedTrackUrl(true);
      window.setTimeout(() => setCopiedTrackUrl(false), 1200);
    } catch {
      setError("Could not copy tracking URL in this browser context.");
    }
  }

  return (
    <main className="min-h-screen px-4 py-6 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] w-full max-w-7xl flex-col gap-6">
        <section className="overflow-hidden rounded-[2rem] border border-white/10 bg-white/5 p-6 shadow-[0_24px_120px_rgba(2,8,23,0.42)] backdrop-blur-xl sm:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl space-y-4">
              <Badge tone="good">Customer driven open tracking</Badge>
              <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl">
                Create a customer, generate a tracking entry, and inspect the opens in one place.
              </h1>
              <p className="max-w-2xl text-base leading-7 text-slate-300 sm:text-lg">
                This dashboard first ensures the customer exists, then lets you create a tracking entry for that customer,
                and finally shows the stats and raw events so you can separate real opens from likely proxy or prefetch hits.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-3 lg:min-w-[420px]">
              <Badge tone="neutral">API proxy: {API_PREFIX}</Badge>
              <Badge tone={healthError ? "warn" : health ? "good" : "neutral"}>
                {healthError ? "Health check failed" : health ? `Backend ${health.status}` : "Health unknown"}
              </Badge>
              <button
                onClick={() => void refreshHealth()}
                className="inline-flex items-center justify-center rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                {healthLoading ? "Checking..." : "Refresh health"}
              </button>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <StatCard label="Tracked entries" value={String(entries.length)} detail="Entries created for the current customer." />
            <StatCard label="Total opens" value={String(summary.totalOpens)} detail="All recorded hits across the loaded entries." />
            <StatCard label="Likely prefetch" value={String(summary.prefetched)} detail="Proxy or prefetch-like requests flagged by the backend." />
            <StatCard label="Latest open" value={summary.latest ? formatDateTime(summary.latest) : "Never"} detail="Most recent event timestamp." />
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
          <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
            <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6 shadow-[0_24px_120px_rgba(2,8,23,0.45)] backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Step 1</div>
                  <h2 className="mt-1 text-xl font-semibold text-white">Load or create customer</h2>
                </div>
                <Badge tone={customer ? "good" : "neutral"}>{customer ? "Loaded" : "Waiting"}</Badge>
              </div>

              <form className="mt-6 space-y-4" onSubmit={handleCustomerSubmit}>
                <label className="block space-y-2">
                  <span className="text-sm text-slate-300">Customer name</span>
                  <input
                    value={customerName}
                    onChange={(event) => setCustomerName(event.target.value)}
                    placeholder="Jane Doe"
                    className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-sky-300/60 focus:bg-white/8"
                  />
                </label>

                <label className="block space-y-2">
                  <span className="text-sm text-slate-300">Customer email</span>
                  <input
                    value={customerEmail}
                    onChange={(event) => setCustomerEmail(event.target.value)}
                    placeholder="customer@example.com"
                    type="email"
                    className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-sky-300/60 focus:bg-white/8"
                  />
                </label>

                <button
                  type="submit"
                  disabled={loadingCustomer}
                  className="inline-flex w-full items-center justify-center rounded-2xl bg-sky-400 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-300 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loadingCustomer ? "Loading customer..." : "Find or create customer"}
                </button>
              </form>

              {customer ? (
                <div className="mt-6 rounded-2xl border border-emerald-400/15 bg-emerald-400/10 p-4 text-sm text-emerald-50">
                  <div className="font-medium">Active customer</div>
                  <div className="mt-1 break-all text-emerald-100/90">{customer.name} - {customer.email}</div>
                  <div className="mt-2 text-emerald-100/70">Created {formatDateTime(customer.created_at)}</div>
                </div>
              ) : (
                <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-slate-300">
                  Enter an email to resolve an existing customer or create a new one automatically.
                </div>
              )}
            </section>

            <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6 shadow-[0_24px_120px_rgba(2,8,23,0.45)] backdrop-blur-xl">
              <div className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Step 2</div>
              <h2 className="mt-1 text-xl font-semibold text-white">Create a tracking entry</h2>
              <p className="mt-2 text-sm leading-6 text-slate-300">
                This will create an entry tied to the current customer. The returned entry ID becomes the pixel path.
              </p>

              <form className="mt-6 space-y-4" onSubmit={handleEntrySubmit}>
                <label className="block space-y-2">
                  <span className="text-sm text-slate-300">Recipient email</span>
                  <input
                    value={recipientEmail}
                    onChange={(event) => setRecipientEmail(event.target.value)}
                    placeholder="recipient@example.com"
                    type="email"
                    disabled={!customer}
                    className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-sky-300/60 focus:bg-white/8 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>

                <button
                  type="submit"
                  disabled={!customer || loadingEntry}
                  className="inline-flex w-full items-center justify-center rounded-2xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loadingEntry ? "Creating entry..." : "Create tracking entry"}
                </button>

                <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={autoRefresh}
                    onChange={(event) => setAutoRefresh(event.target.checked)}
                    className="h-4 w-4"
                  />
                  Auto-refresh entry data every 15s
                </label>
              </form>

              <div className="mt-6 space-y-3 text-sm text-slate-300">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                  Pixel format: <span className="font-medium text-white">{TRACKING_ORIGIN}/track/&lt;entry-id&gt;</span>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                  Stats endpoint: <span className="font-medium text-white">{API_PREFIX}/stats/&lt;entry-id&gt;</span>
                </div>
              </div>
            </section>
          </aside>

          <section className="space-y-6">
            {(message || error) && (
              <div
                className={`rounded-[1.5rem] border p-4 text-sm ${
                  error
                    ? "border-amber-400/20 bg-amber-400/10 text-amber-50"
                    : "border-sky-400/20 bg-sky-400/10 text-sky-50"
                }`}
              >
                {error || message}
              </div>
            )}

            <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6 shadow-[0_24px_120px_rgba(2,8,23,0.45)] backdrop-blur-xl">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Step 3</div>
                  <h2 className="mt-1 text-xl font-semibold text-white">Entry overview</h2>
                </div>
                <Badge tone={loadingOverview ? "warn" : "neutral"}>{loadingOverview ? "Refreshing" : "Live data"}</Badge>
              </div>

              {entries.length === 0 ? (
                <div className="mt-6 rounded-[1.5rem] border border-dashed border-white/10 bg-white/5 px-5 py-8 text-sm leading-6 text-slate-300">
                  No entries have been loaded yet. Create a customer first, then create a tracking entry to see stats and opens.
                </div>
              ) : (
                <div className="mt-6 grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
                  <div className="space-y-4">
                    {entries.map((item) => {
                      const isSelected = item.entry.id === selectedEntry?.entry.id;
                      const trackingUrl = `${TRACKING_ORIGIN}/track/${item.entry.id}`;

                      return (
                        <button
                          key={item.entry.id}
                          onClick={() => setSelectedEntryId(item.entry.id)}
                          className={`w-full rounded-[1.5rem] border p-5 text-left transition ${
                            isSelected
                              ? "border-sky-300/50 bg-sky-400/10"
                              : "border-white/10 bg-white/5 hover:border-white/20 hover:bg-white/7"
                          }`}
                        >
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <div className="text-xs uppercase tracking-[0.25em] text-sky-200/55">Entry</div>
                              <div className="mt-1 text-lg font-semibold text-white">{item.entry.sent_to}</div>
                              <div className="mt-1 text-sm text-slate-300">Created {formatDateTime(item.entry.created_at)}</div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Badge tone={item.stats.likely_prefetch_opens > 0 ? "warn" : "good"}>
                                {item.stats.total_opens} opens
                              </Badge>
                              <Badge tone="neutral">{item.stats.unique_openers} openers</Badge>
                            </div>
                          </div>

                          <div className="mt-4 break-all rounded-2xl border border-white/10 bg-black/20 px-4 py-3 text-sm text-sky-100">
                            {trackingUrl}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-4">
                    {selectedEntry ? (
                      <>
                        <div className="rounded-[1.5rem] border border-white/10 bg-white/5 p-5">
                          <div className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Selected entry</div>
                          <div className="mt-2 text-xl font-semibold text-white">{selectedEntry.entry.sent_to}</div>
                          <div className="mt-2 text-sm text-slate-300">Tracking ID: {selectedEntry.entry.id}</div>
                          <div className="mt-3">
                            <Link
                              href={`/entry/${encodeURIComponent(selectedEntry.entry.id)}`}
                              className="inline-flex rounded-xl border border-white/20 px-3 py-1.5 text-xs text-white hover:bg-white/10"
                            >
                              Open dedicated entry page
                            </Link>
                          </div>

                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              onClick={() => void handleCopyTrackingUrl()}
                              className="inline-flex rounded-xl border border-white/20 px-3 py-1.5 text-xs text-white hover:bg-white/10"
                            >
                              {copiedTrackUrl ? "Copied" : "Copy track URL"}
                            </button>
                            <button
                              onClick={() => void handleSimulateOpen()}
                              disabled={simulatingOpen}
                              className="inline-flex rounded-xl bg-sky-400 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-60"
                            >
                              {simulatingOpen ? "Simulating..." : "Simulate open"}
                            </button>
                          </div>

                          <div className="mt-4 space-y-3">
                            <div className="rounded-2xl border border-white/10 bg-slate-950/80 p-4 text-sm text-slate-200">
                              <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Tracking URL</div>
                              <div className="mt-1 break-all text-sky-100">{`${TRACKING_ORIGIN}/track/${selectedEntry.entry.id}`}</div>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="rounded-2xl border border-white/10 bg-slate-950/80 p-4">
                                <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Last open</div>
                                <div className="mt-2 text-sm text-white">{formatDateTime(selectedEntry.stats.last_open)}</div>
                              </div>
                              <div className="rounded-2xl border border-white/10 bg-slate-950/80 p-4">
                                <div className="text-xs uppercase tracking-[0.2em] text-slate-400">Prefetch opens</div>
                                <div className="mt-2 text-sm text-white">{selectedEntry.stats.likely_prefetch_opens}</div>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="rounded-[1.5rem] border border-white/10 bg-white/5 p-5">
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <div className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Events</div>
                              <h3 className="mt-1 text-lg font-semibold text-white">Raw event feed</h3>
                            </div>
                            <Badge tone={selectedEntry.events.some((event) => event.is_likely_prefetch) ? "warn" : "good"}>
                              {selectedEntry.events.length} events
                            </Badge>
                          </div>

                          <div className="mt-4 max-h-[520px] space-y-3 overflow-auto pr-1">
                            {selectedEntry.events.length === 0 ? (
                              <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/60 px-4 py-6 text-sm text-slate-300">
                                No opens recorded for this entry yet.
                              </div>
                            ) : (
                              selectedEntry.events.map((event) => (
                                <div
                                  key={event.id}
                                  className="rounded-2xl border border-white/10 bg-slate-950/70 p-4"
                                >
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                      <div className="font-medium text-white">{event.ip || "Unknown IP"}</div>
                                      <div className="mt-1 text-sm text-slate-300">{formatDateTime(event.opened_at)}</div>
                                    </div>
                                    <Badge tone={event.is_likely_prefetch ? "warn" : "good"}>
                                      {event.is_likely_prefetch ? "Likely prefetch" : "Likely real open"}
                                    </Badge>
                                  </div>
                                  <div className="mt-3 break-all text-xs leading-5 text-slate-400">{event.user_agent}</div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        <div className="rounded-[1.5rem] border border-white/10 bg-white/5 p-5">
                          <div className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Mock email preview</div>
                          <h3 className="mt-1 text-lg font-semibold text-white">Drop this snippet into your email sender</h3>
                          <p className="mt-2 text-sm text-slate-300">
                            This is a mock tracked email body for the selected entry. Opening it will call the track pixel.
                          </p>
                          <pre className="mt-4 max-h-56 overflow-auto rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-xs text-slate-200">
                            {mockEmailHtml}
                          </pre>
                        </div>
                      </>
                    ) : (
                      <div className="rounded-[1.5rem] border border-dashed border-white/10 bg-white/5 px-5 py-8 text-sm leading-6 text-slate-300">
                        Select an entry on the left to inspect its stats and event trail.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6 shadow-[0_24px_120px_rgba(2,8,23,0.45)] backdrop-blur-xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Latest activity</div>
                  <h2 className="mt-1 text-xl font-semibold text-white">Customer-wide timeline</h2>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">{recentEvents.length} recent events</Badge>
                  <Link
                    href="/recent"
                    className="rounded-xl border border-white/20 px-3 py-1.5 text-xs text-white hover:bg-white/10"
                  >
                    Open recent page
                  </Link>
                </div>
              </div>

              <div className="mt-6 grid gap-3">
                {recentEvents.length === 0 ? (
                  <div className="rounded-[1.5rem] border border-dashed border-white/10 bg-white/5 px-5 py-8 text-sm text-slate-300">
                    Once tracking pixels hit the backend, the latest events will show up here across every entry for this customer.
                  </div>
                ) : (
                  recentEvents.map((event) => (
                    <div key={event.id} className="rounded-[1.25rem] border border-white/10 bg-white/5 p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <div className="text-sm font-medium text-white">{event.entry.sent_to}</div>
                          <div className="mt-1 text-sm text-slate-300">{formatDateTime(event.opened_at)}</div>
                        </div>
                        <Badge tone={event.is_likely_prefetch ? "warn" : "good"}>
                          {event.is_likely_prefetch ? "Prefetch" : "Open"}
                        </Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </section>
        </div>
      </div>
    </main>
  );
}
