"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  formatDateTime,
  getCustomerSnapshots,
  loadActiveCustomer,
  type Customer,
  type Entry,
  type TrackingEvent,
} from "@/lib/tracker";

type RecentEvent = TrackingEvent & { entry: Entry };

export default function RecentEventsPage() {
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [events, setEvents] = useState<RecentEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showOnlyPrefetch, setShowOnlyPrefetch] = useState(false);

  async function loadEvents(active: Customer) {
    setError("");
    setLoading(true);

    try {
      const snapshots = await getCustomerSnapshots(active.id);
      const all = snapshots
        .flatMap((item) => item.events.map((event) => ({ ...event, entry: item.entry })))
        .sort((left, right) => new Date(right.opened_at).getTime() - new Date(left.opened_at).getTime());

      setEvents(all);
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Failed to load recent events");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const active = loadActiveCustomer();
    setCustomer(active);

    if (!active) {
      setLoading(false);
      return;
    }

    void loadEvents(active);
  }, []);

  const summary = useMemo(() => {
    const uniqueEntries = new Set(events.map((event) => event.entry_id)).size;
    const likelyPrefetch = events.filter((event) => event.is_likely_prefetch).length;

    return {
      total: events.length,
      uniqueEntries,
      likelyPrefetch,
    };
  }, [events]);

  const visibleEvents = useMemo(() => {
    if (!showOnlyPrefetch) {
      return events;
    }

    return events.filter((event) => event.is_likely_prefetch);
  }, [events, showOnlyPrefetch]);

  if (!customer) {
    return (
      <main className="min-h-screen px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl rounded-[2rem] border border-white/10 bg-slate-950/70 p-8">
          <h1 className="text-2xl font-semibold text-white">No active customer in local storage</h1>
          <p className="mt-3 text-slate-300">Load or create a customer first from the dashboard.</p>
          <Link
            href="/"
            className="mt-6 inline-flex rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950"
          >
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Recent events</p>
              <h1 className="mt-2 text-3xl font-semibold text-white">Customer timeline across all entries</h1>
              <p className="mt-2 text-slate-300">{customer.name} - {customer.email}</p>
            </div>
            <Link href="/" className="rounded-xl border border-white/20 px-4 py-2 text-sm text-white hover:bg-white/10">
              Back to dashboard
            </Link>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                if (customer) {
                  void loadEvents(customer);
                }
              }}
              className="rounded-xl border border-white/20 px-3 py-1.5 text-xs text-white hover:bg-white/10"
            >
              Refresh events
            </button>
            <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={showOnlyPrefetch}
                onChange={(event) => setShowOnlyPrefetch(event.target.checked)}
                className="h-4 w-4"
              />
              Only likely prefetch
            </label>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Total events</p>
              <p className="mt-2 text-2xl font-semibold text-white">{summary.total}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Entries with activity</p>
              <p className="mt-2 text-2xl font-semibold text-white">{summary.uniqueEntries}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Likely prefetch</p>
              <p className="mt-2 text-2xl font-semibold text-white">{summary.likelyPrefetch}</p>
            </div>
          </div>
        </section>

        <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6">
          {loading ? <p className="text-slate-300">Loading recent events...</p> : null}
          {error ? <p className="text-amber-200">{error}</p> : null}

          {!loading && !error && events.length === 0 ? (
            <p className="text-slate-300">No events yet for this customer.</p>
          ) : null}

          {!loading && !error && events.length > 0 && visibleEvents.length === 0 ? (
            <p className="text-slate-300">No events match the current filter.</p>
          ) : null}

          <div className="space-y-3">
            {visibleEvents.map((event) => (
              <div key={event.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">{event.entry.sent_to}</p>
                    <p className="text-sm text-slate-300">{formatDateTime(event.opened_at)}</p>
                    <p className="mt-1 break-all text-xs text-slate-400">{event.user_agent}</p>
                  </div>
                  <div className="space-y-2 text-right">
                    <span className="inline-flex rounded-full border border-white/20 px-3 py-1 text-xs text-white">
                      {event.ip || "Unknown IP"}
                    </span>
                    <div>
                      <Link
                        href={`/entry/${event.entry_id}`}
                        className="text-xs text-sky-200 underline-offset-2 hover:underline"
                      >
                        View entry details
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
