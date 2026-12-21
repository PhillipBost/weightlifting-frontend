"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react';

type MeetLinkStatusFilter = 'detected' | 'confirmed' | 'rejected' | 'all';

interface CrossFederationMeetLinkRow {
  link_id?: number | string;
  id?: number | string;
  source_federation?: string | null;
  source_meet_id?: number | string | null;
  owlcms_meet_id?: number | string | null;
  target_federation?: string | null;
  target_meet_id?: number | string | null;
  source_meet_name?: string | null;
  target_meet_name?: string | null;
  relationship_type?: 'full_1_to_1' | 'subset_overlap' | 'single_athlete_overlap' | string | null;
  date_delta_days?: number | null;
  shared_linked_athletes?: number | null;
  exact_snatch_cj_matches?: number | null;
  source_coverage_pct?: number | string | null;
  target_coverage_pct?: number | string | null;
  status?: 'detected' | 'confirmed' | 'rejected' | string | null;
  manual_override?: boolean | null;
  evidence?: Record<string, any> | null;
  created_at?: string | null;
}

interface Counts {
  detected: number;
  confirmed: number;
  rejected: number;
}

function formatRelationshipLabel(rel?: string | null): string {
  switch (rel) {
    case 'full_1_to_1':
      return 'Full 1:1 Match';
    case 'subset_overlap':
      return 'Subset Overlap';
    case 'single_athlete_overlap':
      return 'Single Athlete Overlap';
    default:
      return rel || 'Overlap';
  }
}

function formatRelationshipBadgeClass(rel?: string | null): string {
  switch (rel) {
    case 'full_1_to_1':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'subset_overlap':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30';
    case 'single_athlete_overlap':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    default:
      return 'bg-app-surface text-app-secondary border-app-primary';
  }
}

function formatPct(value: number | string | null | undefined): string {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `${num.toFixed(1)}%`;
}

function getFederationMeetHref(federation: string, meetId: number | string | null | undefined): string | null {
  if (!meetId) return null;
  if (federation === 'owlcms') return `/meet/owlcms/${meetId}`;
  if (federation === 'iwf') return `/meet/iwf/${meetId}`;
  if (federation === 'usaw') return `/meet/${meetId}`;
  return null;
}

function formatFederationLabel(federation: string): string {
  if (federation === 'owlcms') return 'OWLCMS';
  if (federation === 'iwf') return 'IWF';
  if (federation === 'usaw') return 'USAW';
  return federation ? federation.toUpperCase() : 'Meet';
}

function formatDateOnly(raw: unknown): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : raw;
}

export function CrossFederationMeetLinkReview({
  onCountChange,
}: {
  onCountChange?: (detectedCount: number) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<MeetLinkStatusFilter>('detected');
  const [links, setLinks] = useState<CrossFederationMeetLinkRow[]>([]);
  const [counts, setCounts] = useState<Counts>({ detected: 0, confirmed: 0, rejected: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actioningId, setActioningId] = useState<string | number | null>(null);

  const loadLinks = useCallback(async (filter: MeetLinkStatusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/meet-links?status=${encodeURIComponent(filter)}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to load meet links (${res.status})`);
      }
      setLinks(Array.isArray(data.links) ? data.links : []);
      if (data.counts) {
        setCounts(data.counts);
        if (typeof data.counts.detected === 'number') {
          onCountChange?.(data.counts.detected);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load cross-federation meet links.');
    } finally {
      setLoading(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    loadLinks(statusFilter);
  }, [statusFilter, loadLinks]);

  const handleAction = async (id: number | string, action: 'confirm' | 'reject') => {
    setActioningId(id);
    setError(null);
    try {
      const res = await fetch('/api/admin/meet-links', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ link_id: id, action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to ${action} meet link.`);
      }
      await loadLinks(statusFilter);
    } catch (err: any) {
      setError(err?.message || `Failed to ${action} meet link.`);
    } finally {
      setActioningId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card-primary p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-app-primary flex items-center gap-2">
              <Link2 className="w-5 h-5 text-accent-primary" />
              <span>Cross-Federation Meet Link Review</span>
            </h2>
            <p className="text-xs text-app-secondary max-w-3xl">
              Review automatically detected meet pairs across OWLCMS, USAW, and IWF (matched within ±7 days using exact snatch and clean &amp; jerk results).{' '}
              <strong className="text-app-primary">Confirm</strong> sets <code className="px-1 py-0.5 rounded bg-app-surface">status = confirmed</code> and <code className="px-1 py-0.5 rounded bg-app-surface">manual_override = true</code>, which queues both meet shards for rebuild with bidirectional links and enrichment.{' '}
              <strong className="text-app-primary">Reject</strong> sets <code className="px-1 py-0.5 rounded bg-app-surface">status = rejected</code> and prevents future pipeline runs from re-staging the pair.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadLinks(statusFilter)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-app-primary bg-app-surface hover:bg-app-hover text-app-secondary hover:text-app-primary transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {([
            ['detected', `Detected (${counts.detected})`],
            ['confirmed', `Confirmed (${counts.confirmed})`],
            ['rejected', `Rejected (${counts.rejected})`],
            ['all', `All (${counts.detected + counts.confirmed + counts.rejected})`],
          ] as Array<[MeetLinkStatusFilter, string]>).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                statusFilter === key
                  ? 'bg-accent-primary text-white border-accent-primary'
                  : 'bg-app-surface text-app-secondary border-app-primary hover:text-app-primary hover:bg-app-hover'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card-primary p-10 flex items-center justify-center gap-2 text-sm text-app-secondary">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading meet link candidates...</span>
        </div>
      ) : links.length === 0 ? (
        <div className="card-primary p-10 text-center text-sm text-app-secondary">
          No {statusFilter === 'all' ? '' : `${statusFilter} `}cross-federation meet links found.
        </div>
      ) : (
        <div className="space-y-3">
          {links.map((link) => {
            const sourceFed = String(
              link.source_federation || (link.owlcms_meet_id ? 'owlcms' : 'owlcms')
            ).toLowerCase();
            const sourceId = link.owlcms_meet_id ?? link.source_meet_id;
            const targetFed = String(link.target_federation || '').toLowerCase();
            const targetId = link.target_meet_id;
            const sourceFedLabel = formatFederationLabel(sourceFed);
            const targetFedLabel = formatFederationLabel(targetFed);
            const sourceHref = getFederationMeetHref(sourceFed, sourceId);
            const targetHref = getFederationMeetHref(targetFed, targetId);
            const evidence = link.evidence && typeof link.evidence === 'object' ? link.evidence : {};
            const sourceName =
              link.source_meet_name ||
              evidence.source_meet_name ||
              evidence.owlcms_meet_name ||
              (sourceId ? `${sourceFedLabel} Meet #${sourceId}` : `${sourceFedLabel} Meet`);
            const targetName =
              link.target_meet_name ||
              evidence.target_meet_name ||
              (targetId ? `${targetFedLabel} Meet #${targetId}` : `${targetFedLabel} Meet`);
            const sourceDate = formatDateOnly(evidence.source_start_date ?? evidence.owlcms_start_date);
            const targetDate = formatDateOnly(evidence.target_start_date ?? evidence.target_date);
            const rowId = link.link_id ?? link.id;
            const isBusy = rowId !== undefined && actioningId === rowId;

            return (
              <div
                key={String(rowId ?? `${sourceFed}-${sourceId}-${targetFed}-${targetId}`)}
                className="card-primary p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-2.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${formatRelationshipBadgeClass(
                        link.relationship_type
                      )}`}
                    >
                      {formatRelationshipLabel(link.relationship_type)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-app-surface border border-app-primary text-app-secondary capitalize">
                      {link.status || 'unknown'}
                    </span>
                    {link.manual_override && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-500/10 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300">
                        Manual Override
                      </span>
                    )}
                    {link.date_delta_days !== null && link.date_delta_days !== undefined && (
                      <span className="text-xs text-app-muted">
                        Date delta: {link.date_delta_days > 0 ? `+${link.date_delta_days}` : link.date_delta_days} days
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    <div className="rounded-lg border border-app-primary/60 bg-app-surface/60 px-3 py-2 min-w-0">
                      <div className="text-[11px] uppercase tracking-wider text-app-muted font-medium">
                        {sourceFedLabel} Meet {sourceId ? `(#${sourceId})` : ''}
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                        {sourceHref ? (
                          <Link
                            href={sourceHref}
                            className="font-semibold text-accent-primary hover:underline truncate"
                          >
                            {sourceName}
                          </Link>
                        ) : (
                          <span className="font-semibold text-app-primary truncate">{sourceName}</span>
                        )}
                        {sourceHref && <ExternalLink className="w-3 h-3 shrink-0 text-app-muted" />}
                      </div>
                      {sourceDate && <div className="text-xs text-app-muted mt-0.5">{sourceDate}</div>}
                    </div>

                    <div className="rounded-lg border border-app-primary/60 bg-app-surface/60 px-3 py-2 min-w-0">
                      <div className="text-[11px] uppercase tracking-wider text-app-muted font-medium">
                        {targetFedLabel} Meet {targetId ? `(#${targetId})` : ''}
                      </div>
                      <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                        {targetHref ? (
                          <Link
                            href={targetHref}
                            className="font-semibold text-accent-primary hover:underline truncate"
                          >
                            {targetName}
                          </Link>
                        ) : (
                          <span className="font-semibold text-app-primary truncate">{targetName}</span>
                        )}
                        {targetHref && <ExternalLink className="w-3 h-3 shrink-0 text-app-muted" />}
                      </div>
                      {targetDate && <div className="text-xs text-app-muted mt-0.5">{targetDate}</div>}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-app-secondary">
                    <span>
                      Exact Snatch &amp; C&amp;J Matches:{' '}
                      <strong className="text-app-primary">{link.exact_snatch_cj_matches ?? '—'}</strong>
                    </span>
                    <span>
                      Shared Linked Athletes:{' '}
                      <strong className="text-app-primary">{link.shared_linked_athletes ?? '—'}</strong>
                    </span>
                    <span>
                      {sourceFedLabel} Coverage:{' '}
                      <strong className="text-app-primary">{formatPct(link.source_coverage_pct)}</strong>
                    </span>
                    <span>
                      {targetFedLabel} Coverage:{' '}
                      <strong className="text-app-primary">{formatPct(link.target_coverage_pct)}</strong>
                    </span>
                  </div>
                </div>

                {link.status !== 'confirmed' ? (
                  <div className="flex items-center gap-2 shrink-0">
                    {link.status !== 'confirmed' && (
                      <button
                        type="button"
                        disabled={isBusy || rowId === undefined}
                        onClick={() => rowId !== undefined && handleAction(rowId, 'confirm')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white transition cursor-pointer disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        <span>Confirm</span>
                      </button>
                    )}
                    {link.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={isBusy || rowId === undefined}
                        onClick={() => rowId !== undefined && handleAction(rowId, 'reject')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-700 hover:bg-rose-800 text-white transition cursor-pointer disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>Reject</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || rowId === undefined}
                      onClick={() => rowId !== undefined && handleAction(rowId, 'reject')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 transition cursor-pointer disabled:opacity-60"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      <span>Revoke</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
