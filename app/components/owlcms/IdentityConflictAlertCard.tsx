"use client";

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  XCircle,
} from 'lucide-react';

interface IdentityConflictItem {
  id: string;
  category: string;
  status: string;
  title: string;
  primary_entity_type: string;
  primary_entity_id: number | null;
  candidate_entity_type: string | null;
  candidate_entity_id: number | null;
  confidence_score: number | null;
  evidence: Record<string, unknown>;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
}

interface IdentityConflictAlertCardProps {
  item: IdentityConflictItem;
  onResolved?: (summaryMessage: string) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readText(
  value: Record<string, unknown>,
  key: string
): string | null {
  const raw = value[key];
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  return text || null;
}

function readStringArray(
  value: Record<string, unknown>,
  key: string
): string[] {
  const raw = value[key];
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry) => entry !== null && entry !== undefined)
    .map((entry) => String(entry).trim())
    .filter(Boolean);
}

function formatEasternDateTime(dateStr?: string | null): string {
  if (!dateStr) return 'Unknown';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return dateStr;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

function formatConflictReason(reason: string | null): string {
  if (reason === 'shared_membership_shard_key') {
    return 'Two or more distinct USAW lifters competed for the same membership-number athlete shard.';
  }
  if (reason === 'unverified_multi_internal_id_shard') {
    return 'A single athlete shard aggregated multiple distinct Sport80 profile IDs without a manually verified alias.';
  }
  return (
    reason ||
    'Multiple USAW lifter records collided during shard assembly.'
  );
}

export function IdentityConflictAlertCard({
  item,
  onResolved,
}: IdentityConflictAlertCardProps) {
  const evidence = isRecord(item.evidence) ? item.evidence : {};
  const isSharedMembership = item.category === 'shared_membership_number';
  const profiles = useMemo(
    () =>
      Array.isArray(evidence.usaw_profiles)
        ? evidence.usaw_profiles.filter(isRecord)
        : [],
    [evidence.usaw_profiles]
  );

  const membershipNumber = readText(evidence, 'membership_number');
  const shardKey = readText(evidence, 'shard_key');
  const conflictReason = readText(evidence, 'conflict_reason');
  const detectedAt = readText(evidence, 'detected_at') || item.created_at;
  const conflictingLifterIds = readStringArray(
    evidence,
    'conflicting_lifter_ids'
  );
  const conflictingInternalIds = isSharedMembership
    ? readStringArray(evidence, 'distinct_internal_ids')
    : readStringArray(evidence, 'conflicting_internal_ids');

  const [submittingStatus, setSubmittingStatus] = useState<
    'RESOLVED' | 'REJECTED' | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [completedStatus, setCompletedStatus] = useState<string | null>(null);
  const [showRawEvidence, setShowRawEvidence] = useState(false);

  const isPending = item.status === 'PENDING' && !completedStatus;

  const handleTriage = async (resolution: 'RESOLVED' | 'REJECTED') => {
    setSubmittingStatus(resolution);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewId: item.id,
          resolution,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update conflict alert.');
      }
      const message =
        resolution === 'RESOLVED'
          ? 'Conflict alert marked resolved.'
          : 'Conflict alert dismissed.';
      setCompletedStatus(resolution);
      onResolved?.(message);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unexpected error updating conflict alert.'
      );
    } finally {
      setSubmittingStatus(null);
    }
  };

  return (
    <article className="card-primary space-y-4 p-5 rounded-2xl border-l-2 border-l-rose-500 shadow-lg hover:shadow-xl dark:shadow-2xl dark:shadow-black/60">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <AlertOctagon className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="text-sm font-bold text-app-primary">
              {item.title}
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
              {isSharedMembership
                ? 'Shared Membership Number'
                : 'Conflicting Shard Write'}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                isPending
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              }`}
            >
              Status: {completedStatus || item.status}
            </span>
          </div>
          <p className="text-[11px] text-app-muted flex items-center gap-2 flex-wrap">
            <span>Detected {formatEasternDateTime(detectedAt)}</span>
            {membershipNumber && (
              <>
                <span>•</span>
                <span>Membership #{membershipNumber}</span>
              </>
            )}
            {shardKey && (
              <>
                <span>•</span>
                <span>Shard key: {shardKey}</span>
              </>
            )}
          </p>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-rose-500/[0.04] border border-rose-500/20">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <section className="p-3 rounded-lg bg-white/[0.03] border border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-rose-400 tracking-wider">
              1. Detected Conflict
            </h3>
            <p className="text-app-secondary leading-relaxed">
              {isSharedMembership
                ? `Multiple distinct USAW lifter records currently share Membership #${membershipNumber || 'unknown'}. Automatic ingestion will not blindly trust this membership number until resolved.`
                : formatConflictReason(conflictReason)}
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
              {conflictingLifterIds.length > 0 && (
                <>
                  <dt className="text-app-muted">Conflicting Lifter IDs</dt>
                  <dd className="text-app-primary font-mono">
                    {conflictingLifterIds.map((id) => `#${id}`).join(', ')}
                  </dd>
                </>
              )}
              {conflictingInternalIds.length > 0 && (
                <>
                  <dt className="text-app-muted">Distinct Sport80 IDs</dt>
                  <dd className="text-app-primary font-mono">
                    {conflictingInternalIds.map((id) => `#${id}`).join(', ')}
                  </dd>
                </>
              )}
            </dl>
          </section>

          <section className="p-3 rounded-lg bg-white/[0.03] border border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">
              2. Alert Triage Impact
            </h3>
            <p className="text-app-secondary leading-relaxed">
              This is a diagnostic alert—neither button modifies lifter records
              or athlete shards. Resolve the underlying conflict via Homonym
              Split, Fractured Profile Merge, Alias Separation, or a direct
              database correction, then clear this alert.
            </p>
            <p className="text-[11px] text-app-muted">
              If the conflict still exists on the next lifter update or shard
              build, a fresh pending alert will be staged automatically.
            </p>
          </section>
        </div>
      </div>

      {profiles.length > 0 && (
        <section className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-app-primary">
              Conflicting USAW Profiles
            </h3>
            <span className="text-[10px] text-app-muted">
              Profile links open each lifter directly via /athlete/u-&lt;id&gt;
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {profiles.map((profile, index) => {
              const lifterId = readText(profile, 'lifter_id');
              const name = readText(profile, 'athlete_name') || 'USAW Athlete';
              const member = readText(profile, 'membership_number');
              const internalId = readText(profile, 'internal_id');
              const href = lifterId
                ? `/athlete/u-${encodeURIComponent(lifterId)}`
                : null;
              return (
                <div
                  key={`${lifterId || internalId || index}`}
                  className="p-3 rounded-lg border border-app-primary bg-white/[0.02] space-y-1.5"
                >
                  <div className="font-semibold text-app-primary text-xs">
                    {name}
                  </div>
                  <dl className="text-[10px] grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                    <dt className="text-app-muted">Lifter</dt>
                    <dd className="text-app-secondary">
                      #{lifterId || 'unknown'}
                    </dd>
                    <dt className="text-app-muted">Membership</dt>
                    <dd className="text-app-secondary">
                      {member || 'Unassigned'}
                    </dd>
                    <dt className="text-app-muted">Sport80 ID</dt>
                    <dd className="text-app-secondary">
                      {internalId || 'Unavailable'}
                    </dd>
                  </dl>
                  {href && (
                    <Link
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-400 hover:text-indigo-300"
                    >
                      <span>Open isolated lifter profile</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {completedStatus ? (
        <section className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Alert status updated to <strong>{completedStatus}</strong>.
          </span>
        </section>
      ) : isPending ? (
        <section className="flex items-center justify-between gap-3 flex-wrap pt-1">
          {errorMessage ? (
            <div className="text-xs text-rose-300 flex items-center gap-1.5">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          ) : (
            <span className="text-[11px] text-app-muted">
              Archive this alert once the underlying membership or shard
              conflict is addressed.
            </span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submittingStatus !== null}
              onClick={() => handleTriage('REJECTED')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-app-primary bg-app-secondary text-app-primary hover:bg-app-hover transition disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {submittingStatus === 'REJECTED' && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>Dismiss Alert</span>
            </button>
            <button
              type="button"
              disabled={submittingStatus !== null}
              onClick={() => handleTriage('RESOLVED')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-500/50 transition disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {submittingStatus === 'RESOLVED' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>Mark Resolved</span>
            </button>
          </div>
        </section>
      ) : null}

      <section className="rounded-xl border border-app-primary overflow-hidden">
        <button
          type="button"
          onClick={() => setShowRawEvidence((current) => !current)}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 bg-white/[0.02] hover:bg-white/[0.04] text-xs text-app-secondary"
        >
          <span className="flex items-center gap-2 font-semibold">
            <FileText className="w-3.5 h-3.5" />
            Raw staged evidence
          </span>
          {showRawEvidence ? (
            <ChevronDown className="w-3.5 h-3.5" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5" />
          )}
        </button>
        {showRawEvidence && (
          <pre className="max-h-80 overflow-auto p-3 text-[10px] leading-relaxed bg-slate-950/70 text-slate-300 whitespace-pre-wrap break-words">
            {JSON.stringify(evidence, null, 2)}
          </pre>
        )}
      </section>
    </article>
  );
}
