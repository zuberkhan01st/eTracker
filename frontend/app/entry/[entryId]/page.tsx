"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import {
  TRACKING_ORIGIN,
  fetchJson,
  formatDateTime,
  simulateTrackOpen,
  type Entry,
  type Stats,
  type TrackingEvent,
} from "@/lib/tracker";

type ViewState = {
  entry: Entry | null;
  stats: Stats | null;
  events: TrackingEvent[];
};

export default function EntryDetailsPage() {
  const params = useParams<{ entryId: string }>();
  const entryId = decodeURIComponent(params.entryId);

  const [state, setState] = useState<ViewState>({
    entry: null,
    stats: null,
    events: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [simulating, setSimulating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [stats, events] = await Promise.all([
        fetchJson<Stats>(`/stats/${encodeURIComponent(entryId)}`),
        fetchJson<TrackingEvent[] | null>(`/events/${encodeURIComponent(entryId)}`),
      ]);

      setState({ entry: null, stats, events: events ?? [] });
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Failed to load entry details");
    } finally {
      setLoading(false);
    }
  }, [entryId]);

  useEffect(() => {
    if (entryId) {
      void load();
    }
  }, [entryId, load]);

  async function handleSimulateOpen() {
    setSimulating(true);
    setError("");

    try {
      await simulateTrackOpen(entryId);
      await load();
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : "Failed to simulate open");
    } finally {
      setSimulating(false);
    }
  }

  return (
    <main className="min-h-screen px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.25em] text-sky-200/60">Entry details</p>
              <h1 className="mt-2 text-3xl font-semibold text-white">Events for selected tracking entry</h1>
              <p className="mt-2 break-all text-slate-300">Entry ID: {entryId}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => void load()}
                className="rounded-xl border border-white/20 px-4 py-2 text-sm text-white hover:bg-white/10"
              >
                Refresh
              </button>
              <button
                onClick={() => void handleSimulateOpen()}
                disabled={simulating}
                className="rounded-xl bg-sky-400 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-300 disabled:opacity-60"
              >
                {simulating ? "Simulating..." : "Simulate open"}
              </button>
              <Link href="/recent" className="rounded-xl border border-white/20 px-4 py-2 text-sm text-white hover:bg-white/10">
                Recent events page
              </Link>
              <Link href="/" className="rounded-xl border border-white/20 px-4 py-2 text-sm text-white hover:bg-white/10">
                Dashboard
              </Link>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
            <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Tracking URL</p>
            <p className="mt-2 break-all text-sm text-sky-100">{`${TRACKING_ORIGIN}/track/${entryId}`}</p>
          </div>
        </section>

        <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6">
          {loading ? <p className="text-slate-300">Loading entry details...</p> : null}
          {error ? <p className="text-amber-200">{error}</p> : null}

          {!loading && !error && state.stats ? (
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Total opens</p>
                <p className="mt-2 text-2xl font-semibold text-white">{state.stats.total_opens}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Unique openers</p>
                <p className="mt-2 text-2xl font-semibold text-white">{state.stats.unique_openers}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Likely prefetch</p>
                <p className="mt-2 text-2xl font-semibold text-white">{state.stats.likely_prefetch_opens}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/5 p-4">
                <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Last open</p>
                <p className="mt-2 text-sm font-semibold text-white">{formatDateTime(state.stats.last_open)}</p>
              </div>
            </div>
          ) : null}
        </section>

        <section className="rounded-[2rem] border border-white/10 bg-slate-950/70 p-6">
          <h2 className="text-xl font-semibold text-white">Raw event feed</h2>
          <div className="mt-4 space-y-3">
            {!loading && !error && state.events.length === 0 ? <p className="text-slate-300">No events recorded yet.</p> : null}

            {state.events.map((event) => (
              <article key={event.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-white">{event.ip || "Unknown IP"}</p>
                    <p className="text-sm text-slate-300">{formatDateTime(event.opened_at)}</p>
                  </div>
                  <span className="inline-flex rounded-full border border-white/20 px-3 py-1 text-xs text-white">
                    {event.is_likely_prefetch ? "Likely prefetch" : "Likely open"}
                  </span>
                </div>
                <p className="mt-2 break-all text-xs text-slate-400">{event.user_agent}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
