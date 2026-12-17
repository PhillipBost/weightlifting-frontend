"use client";

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Loader2,
  Repeat,
  Send,
  XCircle,
} from 'lucide-react';
import {
  CONFLICT_ALERT_PROMOTION_STREAMS,
  orderUsawConsolidationPair,
  recommendConflictPromotionStream,
  type ConflictAlertPromotionCategory,
} from '@/lib/reporting/stageReview';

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

export interface ConflictAlertPromotionResult {
  alertId: string;
  summaryMessage: string;
  category: string;
  dashboardFilter: string;
  searchHint: string;
  alreadyStaged: boolean;
}

interface IdentityConflictAlertCardProps {
  item: IdentityConflictItem;
  onResolved?: (summaryMessage: string) => void;
  onPromoted?: (payload: ConflictAlertPromotionResult) => void;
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
  onPromoted,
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

  // Normalized selectable USAW profiles from evidence.usaw_profiles (falling back to conflicting_lifter_ids)
  const selectableProfiles = useMemo(() => {
    const fromProfiles = profiles
      .map((p) => {
        const lid = Number(readText(p, 'lifter_id'));
        if (!Number.isInteger(lid) || lid <= 0) return null;
        const internalRaw = readText(p, 'internal_id');
        return {
          lifter_id: lid,
          athlete_name: readText(p, 'athlete_name') || `USAW Lifter #${lid}`,
          membership_number: readText(p, 'membership_number'),
          internal_id: internalRaw && /^\d+$/.test(internalRaw) ? Number(internalRaw) : null,
        };
      })
      .filter(
        (
          entry
        ): entry is {
          lifter_id: number;
          athlete_name: string;
          membership_number: string | null;
          internal_id: number | null;
        } => Boolean(entry)
      );

    if (fromProfiles.length > 0) return fromProfiles;

    return conflictingLifterIds
      .map((raw) => Number(raw))
      .filter((lid) => Number.isInteger(lid) && lid > 0)
      .map((lid) => ({
        lifter_id: lid,
        athlete_name: `USAW Lifter #${lid}`,
        membership_number: membershipNumber,
        internal_id: null as number | null,
      }));
  }, [profiles, conflictingLifterIds, membershipNumber]);

  const recommendedStream = useMemo(
    () =>
      recommendConflictPromotionStream({
        conflictReason,
        primaryName: selectableProfiles[0]?.athlete_name || null,
        secondaryName: selectableProfiles[1]?.athlete_name || null,
      }),
    [conflictReason, selectableProfiles]
  );

  const [pushOpen, setPushOpen] = useState(false);
  const [targetCategory, setTargetCategory] =
    useState<ConflictAlertPromotionCategory>(recommendedStream);
  const [primaryLifterId, setPrimaryLifterId] = useState<number>(
    selectableProfiles[0]?.lifter_id || 0
  );
  const [secondaryLifterId, setSecondaryLifterId] = useState<number>(
    selectableProfiles[1]?.lifter_id || 0
  );
  const [swapDirection, setSwapDirection] = useState(false);
  const [promotionNotes, setPromotionNotes] = useState('');
  const [promoting, setPromoting] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);

  const activeStreamMeta = useMemo(
    () =>
      CONFLICT_ALERT_PROMOTION_STREAMS.find(
        (s) => s.category === targetCategory
      ) || CONFLICT_ALERT_PROMOTION_STREAMS[0],
    [targetCategory]
  );

  const selectedPrimaryProfile = useMemo(
    () =>
      selectableProfiles.find((p) => p.lifter_id === primaryLifterId) ||
      selectableProfiles[0] ||
      null,
    [selectableProfiles, primaryLifterId]
  );

  const selectedSecondaryProfile = useMemo(
    () =>
      selectableProfiles.find((p) => p.lifter_id === secondaryLifterId) ||
      selectableProfiles.find(
        (p) => p.lifter_id !== selectedPrimaryProfile?.lifter_id
      ) ||
      null,
    [selectableProfiles, secondaryLifterId, selectedPrimaryProfile]
  );

  const isUsawConsolidation = [
    'duplicate_profile',
    'name_change_merge',
    'data_hygiene_typo',
  ].includes(targetCategory);

  const directionPreview = useMemo(() => {
    if (
      !isUsawConsolidation ||
      !selectedPrimaryProfile ||
      !selectedSecondaryProfile ||
      selectedPrimaryProfile.lifter_id === selectedSecondaryProfile.lifter_id
    ) {
      return null;
    }
    const ordered = orderUsawConsolidationPair(
      selectedPrimaryProfile,
      selectedSecondaryProfile
    );
    return swapDirection
      ? { donor: ordered.survivor, survivor: ordered.donor }
      : ordered;
  }, [
    isUsawConsolidation,
    selectedPrimaryProfile,
    selectedSecondaryProfile,
    swapDirection,
  ]);

  const isPending = item.status === 'PENDING' && !completedStatus;

  const handlePromote = async () => {
    if (!selectedPrimaryProfile || promoting) return;
    setPromoting(true);
    setPromoteError(null);

    try {
      const response = await fetch('/api/admin/review-queue/promote-conflict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          alertId: item.id,
          category: targetCategory,
          primaryLifterId: selectedPrimaryProfile.lifter_id,
          secondaryLifterId: activeStreamMeta.supportsSecondAthlete
            ? selectedSecondaryProfile?.lifter_id ?? null
            : null,
          swapDirection,
          notes: promotionNotes.trim() || undefined,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(
          data?.error || 'Failed to push conflict alert to Identity Review.'
        );
      }

      setCompletedStatus('RESOLVED');
      onPromoted?.({
        alertId: item.id,
        summaryMessage:
          data.summary_message ||
          `Promoted conflict alert to ${activeStreamMeta.label} and cleared alert.`,
        category: String(data.review?.category || targetCategory),
        dashboardFilter: String(
          data.dashboard_filter || activeStreamMeta.dashboardFilter
        ),
        searchHint: String(
          data.search_hint ||
            membershipNumber ||
            selectedPrimaryProfile.athlete_name
        ),
        alreadyStaged: Boolean(data.already_staged),
      });
    } catch (err: unknown) {
      setPromoteError(
        err instanceof Error
          ? err.message
          : 'Unexpected error promoting conflict alert.'
      );
    } finally {
      setPromoting(false);
    }
  };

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
            <AlertOctagon className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0" />
            <span className="text-sm font-bold text-app-primary">
              {item.title}
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/15 text-rose-800 dark:text-rose-300 border border-rose-500/30">
              {isSharedMembership
                ? 'Shared Membership Number'
                : 'Conflicting Shard Write'}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                isPending
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                  : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
              }`}
            >
              Status: {completedStatus || item.status}
            </span>
          </div>
          <p className="text-[11px] text-app-tertiary dark:text-app-muted flex items-center gap-2 flex-wrap">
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
          <section className="p-3 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-rose-800 dark:text-rose-400 tracking-wider">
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
                  <dt className="text-app-tertiary dark:text-app-muted">Conflicting Lifter IDs</dt>
                  <dd className="text-app-primary font-mono">
                    {conflictingLifterIds.map((id) => `#${id}`).join(', ')}
                  </dd>
                </>
              )}
              {conflictingInternalIds.length > 0 && (
                <>
                  <dt className="text-app-tertiary dark:text-app-muted">Distinct Sport80 IDs</dt>
                  <dd className="text-app-primary font-mono">
                    {conflictingInternalIds.map((id) => `#${id}`).join(', ')}
                  </dd>
                </>
              )}
            </dl>
          </section>

          <section className="p-3 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-amber-800 dark:text-amber-400 tracking-wider">
              2. Alert Triage Impact
            </h3>
            <p className="text-app-secondary leading-relaxed">
              This is a diagnostic alert—neither button modifies lifter records
              or athlete shards. Resolve the underlying conflict via Homonym
              Split, Fractured Profile Merge, Alias Separation, or a direct
              database correction, then clear this alert.
            </p>
            <p className="text-[11px] text-app-tertiary dark:text-app-muted">
              If the conflict still exists on the next lifter update or shard
              build, a fresh pending alert will be staged automatically.
            </p>
          </section>
        </div>
      </div>

      {profiles.length > 0 && (
        <section className="p-3.5 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-app-primary">
              Conflicting USAW Profiles
            </h3>
            <span className="text-[10px] text-app-tertiary dark:text-app-muted">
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
                  className="p-3 rounded-lg border border-app-primary bg-app-primary dark:bg-white/[0.02] space-y-1.5"
                >
                  <div className="font-semibold text-app-primary text-xs">
                    {name}
                  </div>
                  <dl className="text-[10px] grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                    <dt className="text-app-tertiary dark:text-app-muted">Lifter</dt>
                    <dd className="text-app-secondary">
                      #{lifterId || 'unknown'}
                    </dd>
                    <dt className="text-app-tertiary dark:text-app-muted">Membership</dt>
                    <dd className="text-app-secondary">
                      {member || 'Unassigned'}
                    </dd>
                    <dt className="text-app-tertiary dark:text-app-muted">Sport80 ID</dt>
                    <dd className="text-app-secondary">
                      {internalId || 'Unavailable'}
                    </dd>
                  </dl>
                  {href && (
                    <Link
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300"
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
        <section className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Alert status updated to <strong>{completedStatus}</strong>.
          </span>
        </section>
      ) : isPending ? (
        <div className="space-y-3 pt-1">
          <section className="flex items-center justify-between gap-3 flex-wrap">
            {errorMessage ? (
              <div className="text-xs text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            ) : (
              <span className="text-[11px] text-app-tertiary dark:text-app-muted">
                Push conflicting lifters to an actionable review card (automatically clears this alert), or archive it manually.
              </span>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              {selectableProfiles.length > 0 && (
                <button
                  type="button"
                  disabled={submittingStatus !== null || promoting}
                  onClick={() => {
                    setPushOpen((prev) => !prev);
                    setPromoteError(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                    pushOpen
                      ? 'bg-indigo-700 dark:bg-indigo-600 text-white border-indigo-500'
                      : 'bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-800 dark:text-indigo-300 border-indigo-500/40'
                  }`}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {pushOpen ? 'Hide Push Panel' : 'Push to Identity Review'}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={submittingStatus !== null || promoting}
                onClick={() => handleTriage('REJECTED')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-app-primary bg-app-secondary text-app-primary hover:bg-app-surface transition disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {submittingStatus === 'REJECTED' && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                <span>Dismiss Alert</span>
              </button>
              <button
                type="button"
                disabled={submittingStatus !== null || promoting}
                onClick={() => handleTriage('RESOLVED')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white border border-emerald-500/50 transition disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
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

          {pushOpen && selectableProfiles.length > 0 && (
            <section className="p-4 rounded-xl bg-app-primary dark:bg-white/[0.03] border border-indigo-500/35 space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-app-secondary">
                    Target Identity Review Dashboard Card
                  </label>
                  <select
                    value={targetCategory}
                    onChange={(e) => {
                      setTargetCategory(
                        e.target.value as ConflictAlertPromotionCategory
                      );
                      setPromoteError(null);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-xs font-medium bg-app-primary border border-app-secondary text-app-primary"
                  >
                    {CONFLICT_ALERT_PROMOTION_STREAMS.map((stream) => (
                      <option key={stream.category} value={stream.category}>
                        {stream.label}
                        {stream.category === recommendedStream
                          ? ' (Recommended)'
                          : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-app-tertiary dark:text-app-muted leading-snug">
                    {activeStreamMeta.shortDescription}
                  </p>
                </div>

                {/* Profile Selection (shown when >2 profiles or for single-profile streams with >=2 choices) */}
                {(selectableProfiles.length > 2 ||
                  (!activeStreamMeta.requiresSecondAthlete &&
                    selectableProfiles.length >= 2)) && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-app-secondary">
                        {activeStreamMeta.requiresSecondAthlete
                          ? 'First Conflicting Profile'
                          : 'Anchor USAW Profile'}
                      </label>
                      <select
                        value={selectedPrimaryProfile?.lifter_id || ''}
                        onChange={(e) =>
                          setPrimaryLifterId(Number(e.target.value))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
                      >
                        {selectableProfiles.map((p) => (
                          <option key={p.lifter_id} value={p.lifter_id}>
                            {p.athlete_name} (Lifter #{p.lifter_id}
                            {p.internal_id
                              ? ` • Sport80 #${p.internal_id}`
                              : ' • No Sport80 ID'}
                            )
                          </option>
                        ))}
                      </select>
                    </div>
                    {activeStreamMeta.supportsSecondAthlete && (
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-app-secondary">
                          {activeStreamMeta.requiresSecondAthlete
                            ? 'Second Conflicting Profile'
                            : 'Optional Sibling Profile'}
                        </label>
                        <select
                          value={selectedSecondaryProfile?.lifter_id || ''}
                          onChange={(e) =>
                            setSecondaryLifterId(Number(e.target.value))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
                        >
                          {selectableProfiles
                            .filter(
                              (p) =>
                                p.lifter_id !==
                                selectedPrimaryProfile?.lifter_id
                            )
                            .map((p) => (
                              <option key={p.lifter_id} value={p.lifter_id}>
                                {p.athlete_name} (Lifter #{p.lifter_id}
                                {p.internal_id
                                  ? ` • Sport80 #${p.internal_id}`
                                  : ' • No Sport80 ID'}
                                )
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* USAW Consolidation Direction Preview & Swap */}
              {directionPreview && (
                <div className="p-2.5 px-3 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap text-[11px] text-app-primary">
                    <span className="text-app-secondary font-semibold">
                      Default Direction:
                    </span>
                    <span className="px-2 py-0.5 rounded bg-app-primary border border-app-primary font-mono">
                      Donor: {directionPreview.donor.athlete_name} (#
                      {directionPreview.donor.lifter_id}
                      {directionPreview.donor.internal_id
                        ? ` • Sport80 #${directionPreview.donor.internal_id}`
                        : ' • No Sport80 ID'}
                      )
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-sky-800 dark:text-sky-400" />
                    <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-mono font-semibold">
                      Surviving Primary: {directionPreview.survivor.athlete_name}{' '}
                      (#{directionPreview.survivor.lifter_id}
                      {directionPreview.survivor.internal_id
                        ? ` • Sport80 #${directionPreview.survivor.internal_id}`
                        : ' • No Sport80 ID'}
                      )
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSwapDirection((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-app-secondary hover:bg-app-surface border border-app-primary text-app-primary transition cursor-pointer"
                    title="Reverse donor and surviving primary direction (also swappable on the Review Dashboard card)"
                  >
                    <Repeat className="w-3 h-3" />
                    <span>Swap Direction</span>
                  </button>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-app-secondary">
                  Optional Reviewer Note
                </label>
                <input
                  type="text"
                  value={promotionNotes}
                  onChange={(e) => setPromotionNotes(e.target.value)}
                  placeholder="Optional context attached to the promoted review card..."
                  className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-tertiary dark:placeholder:text-app-muted"
                />
              </div>

              {promoteError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/35 text-rose-700 dark:text-rose-300 text-[11px] flex items-center gap-2">
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{promoteError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                <span className="text-[11px] text-app-tertiary dark:text-app-muted">
                  Pushing creates the review card and immediately clears this alert as Resolved.
                </span>
                <button
                  type="button"
                  disabled={
                    promoting ||
                    !selectedPrimaryProfile ||
                    (activeStreamMeta.requiresSecondAthlete &&
                      (!selectedSecondaryProfile ||
                        selectedSecondaryProfile.lifter_id ===
                          selectedPrimaryProfile.lifter_id))
                  }
                  onClick={handlePromote}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white disabled:opacity-50 transition cursor-pointer shadow"
                >
                  {promoting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Push to {activeStreamMeta.label} &amp; Clear Alert</span>
                </button>
              </div>
            </section>
          )}
        </div>
      ) : null}

      <section className="rounded-xl border border-app-primary overflow-hidden">
        <button
          type="button"
          onClick={() => setShowRawEvidence((current) => !current)}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.04] text-xs text-app-secondary"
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
          <pre className="max-h-80 overflow-auto p-3 text-[10px] leading-relaxed bg-app-primary dark:bg-slate-950/70 text-app-secondary dark:text-slate-300 whitespace-pre-wrap break-words">
            {JSON.stringify(evidence, null, 2)}
          </pre>
        )}
      </section>
    </article>
  );
}
