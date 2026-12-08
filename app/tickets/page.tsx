'use client';

import React, { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  Search,
  Ticket,
} from 'lucide-react';
import { useAuth } from '@/app/components/AuthProvider';
import {
  formatEasternTimestamp,
  ISSUE_CATEGORY_LABELS,
  TICKET_STATUS_META,
  type PublicTicketLookupResult,
} from '@/lib/reporting/types';
import { getDataSourceConfig } from '@/lib/reporting/sources';

function TicketCardView({ ticket }: { ticket: PublicTicketLookupResult }) {
  const statusMeta =
    TICKET_STATUS_META[ticket.status] || TICKET_STATUS_META.open;
  const pageSrc = getDataSourceConfig(ticket.page_data_source);

  return (
    <div
      className={`card-primary p-5 sm:p-6 space-y-5 border-l-2 ${statusMeta.accentBorder}`}
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-base font-bold font-mono text-app-primary">
              {ticket.ticket_number}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.badgeClasses}`}
            >
              {statusMeta.label}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${pageSrc.badgeClasses}`}
            >
              {pageSrc.shortBadge}
            </span>
          </div>
          <p className="text-xs text-app-muted">{statusMeta.description}</p>
        </div>

        <div className="text-xs text-app-muted sm:text-right">
          <div>Submitted {formatEasternTimestamp(ticket.created_at)}</div>
          {ticket.resolved_at && (
            <div className="text-emerald-600 dark:text-emerald-400 font-medium">
              Resolved {formatEasternTimestamp(ticket.resolved_at)}
            </div>
          )}
        </div>
      </div>

      {/* Reported Page */}
      <div className="p-3.5 rounded-xl bg-app-primary/40 border border-app-primary flex items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-app-muted">
            Reported {ticket.page_entity_type === 'meet' ? 'Competition' : 'Athlete Profile'}
          </div>
          <div className="text-sm font-semibold text-app-primary truncate">
            {ticket.page_title_snapshot || ticket.page_url}
          </div>
        </div>
        <Link
          href={ticket.page_url}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30 transition-colors"
        >
          <span>
            {ticket.page_entity_type === 'meet'
              ? 'OWLanalytics Meet Results'
              : 'OWLanalytics Athlete Profile'}
          </span>
          <ExternalLink className="w-3.5 h-3.5" />
        </Link>
      </div>

      {/* Resolution Summary (if posted by Admin) */}
      {ticket.public_resolution_note && (
        <div className="p-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4" />
            <span>Administrative Resolution Summary</span>
          </div>
          <p className="text-sm text-app-primary leading-relaxed whitespace-pre-wrap">
            {ticket.public_resolution_note}
          </p>
        </div>
      )}

      {/* Submitted Flagged Items */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-app-muted">
          Flagged Items ({ticket.items.length})
        </h3>
        <div className="space-y-2">
          {ticket.items.map((item, idx) => {
            const itemSrc = getDataSourceConfig(item.target_data_source);
            const snap = item.target_snapshot || {};
            return (
              <div
                key={item.id}
                className="p-3 rounded-xl border border-app-primary bg-app-primary/30 space-y-1.5 text-xs"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-app-muted">#{idx + 1}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${itemSrc.badgeClasses}`}
                  >
                    {itemSrc.shortBadge}
                  </span>
                  <span className="font-semibold text-app-primary">
                    {ISSUE_CATEGORY_LABELS[item.issue_category] ||
                      item.issue_category}
                  </span>
                </div>
                {(snap.meet_name || snap.athlete_name || snap.lifter_name) ? (
                  <div className="text-app-secondary">
                    {[
                      snap.meet_name ? String(snap.meet_name) : null,
                      snap.lifter_name
                        ? String(snap.lifter_name)
                        : snap.athlete_name
                          ? String(snap.athlete_name)
                          : null,
                      snap.weight_class ? String(snap.weight_class) : null,
                      snap.total ? `Total: ${snap.total}kg` : null,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </div>
                ) : null}
                {item.item_notes && (
                  <p className="text-app-secondary italic">
                    &ldquo;{item.item_notes}&rdquo;
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {ticket.summary_notes && (
        <div className="space-y-1">
          <div className="text-xs font-bold uppercase tracking-wider text-app-muted">
            Submitted Narrative
          </div>
          <p className="text-xs sm:text-sm text-app-secondary whitespace-pre-wrap">
            {ticket.summary_notes}
          </p>
        </div>
      )}

      {/* Public Status Timeline */}
      {ticket.events && ticket.events.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-app-primary">
          <div className="text-xs font-bold uppercase tracking-wider text-app-muted flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>Status History</span>
          </div>
          <ol className="space-y-2">
            {ticket.events.map((ev) => (
              <li
                key={ev.id}
                className="flex items-start justify-between gap-3 text-xs"
              >
                <span className="text-app-secondary">
                  {ev.public_message || ev.event_type}
                </span>
                <span className="text-app-muted shrink-0">
                  {formatEasternTimestamp(ev.created_at)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function TicketsPageContent() {
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const initialCode = searchParams.get('code') || '';

  const [activeTab, setActiveTab] = useState<'lookup' | 'mine'>('lookup');
  const [codeInput, setCodeInput] = useState(initialCode);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookedUpTicket, setLookedUpTicket] =
    useState<PublicTicketLookupResult | null>(null);

  const [myTickets, setMyTickets] = useState<PublicTicketLookupResult[]>([]);
  const [myLoading, setMyLoading] = useState(false);
  const [myError, setMyError] = useState<string | null>(null);

  const runLookup = useCallback(async (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    setLookupLoading(true);
    setLookupError(null);
    setLookedUpTicket(null);
    try {
      const res = await fetch('/api/tickets/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'No ticket found for that tracking code.');
      }
      setLookedUpTicket(data.ticket);
    } catch (err) {
      setLookupError(
        err instanceof Error ? err.message : 'Unable to look up ticket.'
      );
    } finally {
      setLookupLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCode) {
      runLookup(initialCode);
    }
  }, [initialCode, runLookup]);

  useEffect(() => {
    if (activeTab !== 'mine' || !user) return;
    let cancelled = false;
    setMyLoading(true);
    setMyError(null);
    fetch('/api/tickets/mine')
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (!data?.success) {
          throw new Error(data?.error || 'Failed to load your tickets.');
        }
        setMyTickets(data.tickets || []);
      })
      .catch((err) => {
        if (!cancelled) {
          setMyError(
            err instanceof Error ? err.message : 'Failed to load your tickets.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setMyLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, user]);

  return (
    <div className="min-h-screen bg-app-gradient py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="card-primary p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <Ticket className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl font-bold text-app-primary">
                  Data Issue Ticket Status
                </h1>
                <p className="text-xs sm:text-sm text-app-secondary">
                  Track reported competition discrepancies and view administrative resolution notes.
                </p>
              </div>
            </div>

            {user && (
              <div className="inline-flex rounded-xl border border-app-primary p-1 bg-app-primary/50 self-start">
                <button
                  type="button"
                  onClick={() => setActiveTab('lookup')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'lookup'
                      ? 'bg-accent-primary text-white'
                      : 'text-app-secondary hover:text-app-primary'
                  }`}
                >
                  Tracking Code Lookup
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('mine')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'mine'
                      ? 'bg-accent-primary text-white'
                      : 'text-app-secondary hover:text-app-primary'
                  }`}
                >
                  My Submitted Reports
                </button>
              </div>
            )}
          </div>

          {activeTab === 'lookup' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runLookup(codeInput);
              }}
              className="flex flex-col sm:flex-row gap-2.5 pt-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-app-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="Enter your tracking code (e.g. 7F3K-9P2M-X4Q8)"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl text-sm font-mono uppercase bg-app-primary border border-app-secondary text-app-primary placeholder:font-sans placeholder:normal-case placeholder:text-app-muted focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                />
              </div>
              <button
                type="submit"
                disabled={lookupLoading || !codeInput.trim()}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold bg-accent-primary hover:bg-accent-primary-hover text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                {lookupLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Check Status</span>
              </button>
            </form>
          )}
        </div>

        {activeTab === 'lookup' ? (
          <>
            {lookupError && (
              <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-sm text-rose-700 dark:text-rose-300">
                {lookupError}
              </div>
            )}
            {lookedUpTicket && <TicketCardView ticket={lookedUpTicket} />}
          </>
        ) : (
          <div className="space-y-4">
            {myLoading ? (
              <div className="card-primary p-8 text-center text-sm text-app-muted flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading your submitted reports...</span>
              </div>
            ) : myError ? (
              <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-sm text-rose-700 dark:text-rose-300">
                {myError}
              </div>
            ) : myTickets.length === 0 ? (
              <div className="card-primary p-10 text-center space-y-2">
                <FileText className="w-8 h-8 text-app-muted mx-auto" />
                <div className="text-sm font-semibold text-app-primary">
                  No submitted reports yet
                </div>
                <p className="text-xs text-app-muted">
                  Reports you submit while signed in will appear here automatically.
                </p>
              </div>
            ) : (
              myTickets.map((ticket) => (
                <TicketCardView key={ticket.id} ticket={ticket} />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function TicketsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-app-gradient flex items-center justify-center text-sm text-app-muted">
          Loading ticket lookup...
        </div>
      }
    >
      <TicketsPageContent />
    </Suspense>
  );
}
