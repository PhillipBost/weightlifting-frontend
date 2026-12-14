"use client";

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  GitFork,
  Loader2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  type AliasEdgeSnapshot,
  type AliasReviewAction,
  type ResolveAliasReviewResult,
} from '@/lib/admin/aliasReview';

interface AliasReviewItem {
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

interface AliasDecoupleReviewCardProps {
  item: AliasReviewItem;
  onResolved?: (summaryMessage: string) => void;
  onOpenTicket?: (ticketNumber: string) => void;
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

function readEntityId(
  value: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const id = readText(value, key);
    if (id) return id;
  }
  return null;
}

function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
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

function getProfileName(profile: Record<string, unknown>): string {
  return (
    readText(profile, 'athlete_name') ||
    readText(profile, 'usaw_athlete_name') ||
    readText(profile, 'name') ||
    'USAW Athlete'
  );
}

function getProfileHref(profile: Record<string, unknown>): string | null {
  const lifterId = readEntityId(profile, 'lifter_id', 'usaw_lifter_id');
  if (lifterId) {
    return `/athlete/u-${encodeURIComponent(lifterId)}`;
  }
  const membershipNumber = readEntityId(
    profile,
    'membership_number',
    'membershipNumber'
  );
  return membershipNumber
    ? `/athlete/${encodeURIComponent(membershipNumber)}`
    : null;
}

function endpointLabels(edge: AliasEdgeSnapshot): string[] {
  return [
    edge.usaw_lifter_id != null
      ? `USAW #${edge.usaw_lifter_id}`
      : null,
    edge.iwf_db_lifter_id != null
      ? `IWF database lifter #${edge.iwf_db_lifter_id}`
      : null,
    edge.iwf_db_lifter_id_2 != null
      ? `IWF database lifter #${edge.iwf_db_lifter_id_2}`
      : null,
    edge.owlcms_lifter_id != null
      ? `OWLCMS lifter #${edge.owlcms_lifter_id}`
      : null,
    edge.owlcms_lifter_id_2 != null
      ? `OWLCMS lifter #${edge.owlcms_lifter_id_2}`
      : null,
  ].filter((label): label is string => Boolean(label));
}

export function AliasDecoupleReviewCard({
  item,
  onResolved,
  onOpenTicket,
}: AliasDecoupleReviewCardProps) {
  const evidence = isRecord(item.evidence) ? item.evidence : {};
  const targetSnapshot = isRecord(evidence.target_snapshot)
    ? evidence.target_snapshot
    : {};
  const profiles = useMemo(
    () =>
      Array.isArray(evidence.usaw_profiles)
        ? evidence.usaw_profiles.filter(isRecord)
        : [],
    [evidence.usaw_profiles]
  );
  const aliasEdges = useMemo(
    () =>
      Array.isArray(evidence.alias_edges)
        ? evidence.alias_edges
            .filter(isRecord)
            .map((edge) => edge as AliasEdgeSnapshot)
            .filter((edge) => edge.alias_id !== null && edge.alias_id !== undefined)
        : [],
    [evidence.alias_edges]
  );
  const candidateAliasId = readEntityId(
    evidence,
    'candidate_alias_id',
    'alias_id'
  );
  const edgeIds = useMemo(
    () => aliasEdges.map((edge) => String(edge.alias_id)),
    [aliasEdges]
  );
  const [selectedAliasId, setSelectedAliasId] = useState(() => {
    if (candidateAliasId && edgeIds.includes(candidateAliasId)) {
      return candidateAliasId;
    }
    return edgeIds.length === 1 ? edgeIds[0] : '';
  });
  const [reason, setReason] = useState('');
  const [submittingAction, setSubmittingAction] =
    useState<AliasReviewAction | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resolutionSummary, setResolutionSummary] = useState<string | null>(
    null
  );
  const [showRawEvidence, setShowRawEvidence] = useState(false);

  useEffect(() => {
    setSelectedAliasId((current) => {
      if (current && edgeIds.includes(current)) return current;
      if (candidateAliasId && edgeIds.includes(candidateAliasId)) {
        return candidateAliasId;
      }
      return edgeIds.length === 1 ? edgeIds[0] : '';
    });
  }, [candidateAliasId, edgeIds]);

  const isReportedProfile =
    item.category === 'alias_decouple_review';
  const identityUnresolved = Boolean(evidence.identity_unresolved);
  const issueTicketId = readText(evidence, 'issue_ticket_id');
  const issueTicketItemId = readText(evidence, 'issue_ticket_item_id');
  const issueTicketNumber = readText(evidence, 'issue_ticket_number');
  const itemNotes = readText(evidence, 'item_notes');
  const targetUrl = safeHttpUrl(targetSnapshot.url);
  const targetLifterId = readEntityId(
    targetSnapshot,
    'lifter_id',
    'usaw_lifter_id'
  );
  const targetMembershipNumber = readEntityId(
    targetSnapshot,
    'membership_number'
  );
  const targetInternalId = readEntityId(targetSnapshot, 'internal_id');
  const existingUsawId = readEntityId(
    evidence,
    'existing_usaw_lifter_id'
  );
  const existingUsawName = readText(
    evidence,
    'existing_usaw_athlete_name'
  );
  const incomingUsawId = readEntityId(
    evidence,
    'incoming_usaw_lifter_id'
  );
  const incomingUsawName = readText(
    evidence,
    'incoming_usaw_athlete_name'
  );
  const bridgeEntityType = readText(evidence, 'bridge_entity_type');
  const bridgeEntityId = readEntityId(evidence, 'bridge_entity_id');
  const linker =
    readText(evidence, 'proposing_linker') ||
    readText(evidence, 'linker');
  const algorithmVersion = readText(evidence, 'algorithm_version');
  const attemptedConfidence = readText(
    evidence,
    'attempted_match_confidence'
  );

  const isPending = item.status === 'PENDING' && !resolutionSummary;
  const trimmedReason = reason.trim();
  const canApproveSeparation =
    isPending &&
    aliasEdges.length > 0 &&
    Boolean(selectedAliasId) &&
    Boolean(trimmedReason) &&
    submittingAction === null;
  const canVerifyNoChange =
    isPending && Boolean(trimmedReason) && submittingAction === null;

  const handleResolve = async (action: AliasReviewAction) => {
    if (!trimmedReason) {
      setErrorMessage('Enter a brief resolution reason before continuing.');
      return;
    }
    if (action === 'APPROVE_SEPARATION' && !selectedAliasId) {
      setErrorMessage('Select the alias edge to separate first.');
      return;
    }

    setSubmittingAction(action);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/admin/review-queue/resolve-alias', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewId: item.id,
          action,
          selectedAliasId:
            action === 'APPROVE_SEPARATION' ? selectedAliasId : null,
          reason: trimmedReason,
        }),
      });
      const payload = (await response
        .json()
        .catch(() => null)) as ResolveAliasReviewResult | null;

      if (!response.ok || !payload?.success) {
        throw new Error(
          payload?.error || 'Failed to resolve alias separation review.'
        );
      }

      const parts: string[] = [
        action === 'APPROVE_SEPARATION'
          ? `Alias ${selectedAliasId} separated`
          : 'Verified no change (all aliases preserved)',
      ];
      if (typeof payload.shards_enqueued === 'number' && payload.shards_enqueued > 0) {
        parts.push(
          `${payload.shards_enqueued} profile rebuild${payload.shards_enqueued === 1 ? '' : 's'} queued`
        );
      }
      if (
        typeof payload.evaluations_blacklisted === 'number' &&
        payload.evaluations_blacklisted > 0
      ) {
        parts.push(
          `${payload.evaluations_blacklisted} automatic match evaluation${payload.evaluations_blacklisted === 1 ? '' : 's'} blacklisted`
        );
      }
      if (payload.ticket_status) {
        parts.push(`linked ticket marked ${payload.ticket_status}`);
      }
      const summary = `${parts.join(' • ')}.`;
      setResolutionSummary(summary);
      onResolved?.(summary);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unexpected error resolving alias review.'
      );
    } finally {
      setSubmittingAction(null);
    }
  };

  return (
    <article className="card-primary space-y-4 p-5 rounded-2xl border-l-2 border-l-fuchsia-500 shadow-lg hover:shadow-xl dark:shadow-2xl dark:shadow-black/60">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold text-app-primary">
              {item.title}
            </span>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-500/30">
              {isReportedProfile
                ? 'Reported Combined Profile'
                : 'Automatic Transitive Collision'}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                item.status === 'PENDING' && !resolutionSummary
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  : item.status === 'APPROVED' ||
                      item.status === 'RESOLVED' ||
                      resolutionSummary
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              }`}
            >
              Status: {resolutionSummary ? 'RESOLVED' : item.status}
            </span>
          </div>
          <p className="text-[11px] text-app-muted flex items-center gap-2 flex-wrap">
            <span>Staged {formatEasternDateTime(item.created_at)}</span>
            <span>•</span>
            <span>{aliasEdges.length} alias edge snapshot(s)</span>
            {item.confidence_score !== null && (
              <>
                <span>•</span>
                <span>Review confidence: {item.confidence_score}%</span>
              </>
            )}
            {issueTicketNumber && (
              <>
                <span>•</span>
                {onOpenTicket ? (
                  <button
                    type="button"
                    onClick={() => onOpenTicket(issueTicketNumber)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-semibold transition cursor-pointer"
                    title={`Open User Issue Ticket ${issueTicketNumber}`}
                  >
                    <span>Ticket {issueTicketNumber}</span>
                  </button>
                ) : (
                  <Link
                    href={`/admin/review?tab=issue_tickets&search=${encodeURIComponent(issueTicketNumber)}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-semibold transition"
                  >
                    <span>Ticket {issueTicketNumber}</span>
                  </Link>
                )}
              </>
            )}
          </p>
        </div>
      </div>

      <div className="p-3.5 rounded-xl bg-fuchsia-500/[0.03] border border-fuchsia-500/20">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <section className="p-3 rounded-lg bg-white/[0.03] border border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-sky-400 tracking-wider">
              1. Current Profile State
            </h3>
            {isReportedProfile ? (
              <div className="space-y-2 text-app-secondary leading-relaxed">
                {identityUnresolved ? (
                  <p className="text-amber-300">
                    The reported identifiers could not be uniquely matched to a
                    single USAW lifter record at staging, so no alias edges were
                    snapshotted. Inspect the report manually or mark Verify No
                    Change.
                  </p>
                ) : (
                  <p>
                    The report snapshot contains{' '}
                    <strong className="text-app-primary">
                      {profiles.length}
                    </strong>{' '}
                    USAW profile record
                    {profiles.length === 1 ? '' : 's'} connected through the
                    aliases shown below.
                  </p>
                )}
                {targetLifterId || targetMembershipNumber || targetInternalId ? (
                  <p>
                    Reported profile evidence: lifter #{targetLifterId || 'unknown'},
                    membership #{targetMembershipNumber || 'unassigned'}, and
                    Sport80 profile #{targetInternalId || 'unknown'}.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-2 text-app-secondary leading-relaxed">
                <p>
                  USAW lifter{' '}
                  <strong className="text-app-primary">
                    #{existingUsawId || item.primary_entity_id || 'unknown'}
                    {existingUsawName ? ` — ${existingUsawName}` : ''}
                  </strong>{' '}
                  already connects through{' '}
                  <strong className="text-app-primary">
                    {bridgeEntityType || 'a bridge entity'}
                    {bridgeEntityId ? ` #${bridgeEntityId}` : ''}
                  </strong>
                  .
                </p>
                <p>
                  Incoming USAW lifter{' '}
                  <strong className="text-app-primary">
                    #{incomingUsawId || item.candidate_entity_id || 'unknown'}
                    {incomingUsawName ? ` — ${incomingUsawName}` : ''}
                  </strong>{' '}
                  would connect two distinct USAW athletes through the same
                  bridge profile.
                </p>
              </div>
            )}
          </section>

          <section className="p-3 rounded-lg bg-white/[0.03] border border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">
              2. Why This Was Flagged
            </h3>
            {isReportedProfile ? (
              <div className="space-y-2 text-app-secondary leading-relaxed">
                <p>
                  {issueTicketId ? `Issue ticket ${issueTicketId}` : 'A user report'}
                  {issueTicketItemId ? `, item ${issueTicketItemId},` : ''} reports
                  that the selected official profile does not belong to this
                  combined athlete.
                </p>
                {itemNotes && (
                  <p className="text-app-primary border-l-2 border-amber-500/40 pl-2">
                    &ldquo;{itemNotes}&rdquo;
                  </p>
                )}
                {targetUrl && (
                  <a
                    href={targetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-sky-400 hover:text-sky-300"
                  >
                    <span>Open reported official profile</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ) : (
              <div className="space-y-2 text-app-secondary leading-relaxed">
                <p>
                  The USAW transitive-collision guard blocked an incoming
                  cross-federation link because it would bridge two distinct
                  USAW lifters through one IWF or OWLCMS profile.
                </p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                  {attemptedConfidence && (
                    <>
                      <dt className="text-app-muted">Attempted confidence</dt>
                      <dd className="text-app-primary font-semibold">
                        {attemptedConfidence}%
                      </dd>
                    </>
                  )}
                  {linker && (
                    <>
                      <dt className="text-app-muted">Proposing linker</dt>
                      <dd className="text-app-primary break-words">{linker}</dd>
                    </>
                  )}
                  {algorithmVersion && (
                    <>
                      <dt className="text-app-muted">Algorithm version</dt>
                      <dd className="text-app-primary break-words">
                        {algorithmVersion}
                      </dd>
                    </>
                  )}
                </dl>
              </div>
            )}
          </section>

          <section className="p-3 rounded-lg bg-white/[0.03] border border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-emerald-400 tracking-wider">
              3. Administrative Decision Impact
            </h3>
            <div className="space-y-2 text-app-secondary leading-relaxed">
              <p>
                <strong className="text-app-primary">
                  Approve Alias Separation
                </strong>{' '}
                removes only the selected alias edge, blocks future automatic
                re-linking for that pair, queues affected athlete profiles for
                rebuilding, and resolves this review and any linked issue
                ticket together.
              </p>
              <p>
                <strong className="text-app-primary">Verify No Change</strong>{' '}
                keeps all existing aliases intact and closes this review (and
                any linked issue ticket) without separating the profiles.
              </p>
            </div>
          </section>
        </div>
      </div>

      {profiles.length > 0 && (
        <section className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-bold text-app-primary">
              USAW Profiles Captured at Staging
            </h3>
            <span className="text-[10px] text-app-muted">
              Snapshot captured when staged
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {profiles.map((profile, index) => {
              const href = getProfileHref(profile);
              const lifterId = readEntityId(
                profile,
                'lifter_id',
                'usaw_lifter_id'
              );
              const membershipNumber = readEntityId(
                profile,
                'membership_number',
                'membershipNumber'
              );
              const internalId = readEntityId(profile, 'internal_id');
              return (
                <div
                  key={`${lifterId || internalId || index}`}
                  className="p-3 rounded-lg border border-app-primary bg-white/[0.02] space-y-1.5"
                >
                  <div className="font-semibold text-app-primary text-xs">
                    {getProfileName(profile)}
                  </div>
                  <dl className="text-[10px] grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                    <dt className="text-app-muted">Lifter</dt>
                    <dd className="text-app-secondary">
                      #{lifterId || 'unknown'}
                    </dd>
                    <dt className="text-app-muted">Membership</dt>
                    <dd className="text-app-secondary">
                      {membershipNumber || 'Unassigned'}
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
                      <span>Open OWLanalytics profile</span>
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="p-3.5 rounded-xl bg-white/[0.02] border border-white/5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-xs font-bold text-app-primary">
              Select the Alias Edge to Separate
            </h3>
            <p className="text-[10px] text-app-muted mt-0.5">
              Choose the specific link that should be removed. The server
              revalidates that this alias is still active before decoupling.
            </p>
          </div>
          <span className="px-2 py-0.5 rounded text-[10px] font-semibold border border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-300">
            {aliasEdges.length} edge{aliasEdges.length === 1 ? '' : 's'}
          </span>
        </div>

        {aliasEdges.length === 0 ? (
          <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">No actionable alias edges staged.</p>
              <p className="text-[11px] mt-0.5">
                {identityUnresolved
                  ? 'The reported profile could not be uniquely matched to a USAW lifter. You can still finalize this review with Verify No Change after investigating.'
                  : candidateAliasId
                    ? `Evidence references alias ${candidateAliasId}, but its edge details were not snapshotted.`
                    : 'No active cross-federation alias edges were found for this profile when staged.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {aliasEdges.map((edge) => {
              const aliasId = String(edge.alias_id);
              const selected = selectedAliasId === aliasId;
              const evaluations = Array.isArray(edge.matching_evaluations)
                ? edge.matching_evaluations
                : [];
              return (
                <label
                  key={aliasId}
                  className={`flex items-start gap-3 p-3 rounded-lg border transition ${
                    isPending ? 'cursor-pointer' : 'cursor-default opacity-80'
                  } ${
                    selected
                      ? 'border-fuchsia-500/60 bg-fuchsia-500/10'
                      : 'border-app-primary bg-white/[0.02] hover:bg-white/[0.04]'
                  }`}
                >
                  <input
                    type="radio"
                    name={`alias-edge-${item.id}`}
                    value={aliasId}
                    checked={selected}
                    disabled={!isPending}
                    onChange={() => setSelectedAliasId(aliasId)}
                    className="mt-0.5 accent-fuchsia-500"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-app-primary break-all">
                        Alias #{aliasId}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                        {edge.match_confidence !== null &&
                          edge.match_confidence !== undefined && (
                            <span className="px-1.5 py-0.5 rounded border border-app-primary bg-app-secondary text-app-secondary">
                              Confidence {edge.match_confidence}%
                            </span>
                          )}
                        <span
                          className={`px-1.5 py-0.5 rounded border ${
                            edge.manual_override
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                              : 'border-app-primary bg-app-secondary text-app-muted'
                          }`}
                        >
                          {edge.manual_override
                            ? 'Manual override'
                            : 'Automatic alias'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded border border-app-primary bg-app-secondary text-app-muted">
                          {evaluations.length} matching evaluation
                          {evaluations.length === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {endpointLabels(edge).map((label, index) => (
                        <React.Fragment key={`${aliasId}-${label}`}>
                          {index > 0 && (
                            <GitFork className="w-3 h-3 text-app-muted rotate-90" />
                          )}
                          <code className="px-2 py-0.5 rounded bg-white/[0.04] text-[10px] text-app-secondary">
                            {label}
                          </code>
                        </React.Fragment>
                      ))}
                    </div>
                    <p className="text-[10px] text-app-muted">
                      Created {formatEasternDateTime(edge.created_at)}
                      {edge.updated_at
                        ? ` • Updated ${formatEasternDateTime(edge.updated_at)}`
                        : ''}
                    </p>
                    {evaluations.length > 0 && (
                      <div className="mt-1.5 space-y-1">
                        {evaluations.map((evaluation, index) => {
                          const evaluationRecord = isRecord(evaluation)
                            ? evaluation
                            : null;
                          const evaluationId = evaluationRecord
                            ? readEntityId(
                                evaluationRecord,
                                'evaluation_id',
                                'id'
                              )
                            : null;
                          const evaluationStatus = evaluationRecord
                            ? readText(evaluationRecord, 'status')
                            : null;
                          const evaluationAlgorithm = evaluationRecord
                            ? readText(evaluationRecord, 'algorithm_version')
                            : null;
                          const evaluationConfidence = evaluationRecord
                            ? readText(evaluationRecord, 'confidence_score')
                            : null;
                          const isBlacklisted = Boolean(
                            evaluationRecord?.is_blacklisted
                          );
                          const evaluatedAt = evaluationRecord
                            ? readText(evaluationRecord, 'evaluated_at')
                            : null;
                          return (
                            <div
                              key={`${aliasId}-evaluation-${evaluationId || index}`}
                              className="px-2 py-1.5 rounded border border-white/5 bg-white/[0.02] text-[10px] text-app-muted flex items-center gap-2 flex-wrap"
                            >
                              <span className="font-semibold text-app-secondary">
                                Evaluation #{evaluationId || index + 1}
                              </span>
                              {evaluationStatus && (
                                <span>Status: {evaluationStatus}</span>
                              )}
                              {evaluationConfidence && (
                                <span>Score: {evaluationConfidence}%</span>
                              )}
                              {isBlacklisted && (
                                <span className="text-rose-300 font-semibold">
                                  Blacklisted
                                </span>
                              )}
                              {evaluationAlgorithm && (
                                <code>Algorithm: {evaluationAlgorithm}</code>
                              )}
                              {evaluatedAt && (
                                <span>
                                  Evaluated {formatEasternDateTime(evaluatedAt)}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {resolutionSummary ? (
        <section className="p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-200 text-xs flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <p>{resolutionSummary}</p>
        </section>
      ) : isPending ? (
        <section className="p-3.5 rounded-xl border border-fuchsia-500/25 bg-fuchsia-500/[0.04] space-y-3">
          <div className="space-y-1.5">
            <label
              htmlFor={`alias-reason-${item.id}`}
              className="block text-xs font-semibold text-app-primary"
            >
              Resolution Reason <span className="text-rose-400">*</span>
            </label>
            <input
              id={`alias-reason-${item.id}`}
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submittingAction !== null}
              placeholder="Explain why this alias is being separated or verified as correct..."
              className="w-full px-3 py-2 rounded-lg text-xs bg-app-secondary border border-app-primary text-app-primary placeholder:text-app-muted focus:outline-none focus:ring-1 focus:ring-fuchsia-500"
            />
          </div>

          {errorMessage && (
            <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-200 text-xs flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{errorMessage}</p>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[11px] text-app-muted">
              {selectedAliasId
                ? `Selected alias edge: ${selectedAliasId}`
                : 'Select an alias edge above to enable separation, or enter a reason to verify no change.'}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canVerifyNoChange}
                onClick={() => handleResolve('VERIFY_NO_CHANGE')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-app-primary bg-app-secondary text-app-primary hover:bg-app-hover transition disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
              >
                {submittingAction === 'VERIFY_NO_CHANGE' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span>Verify No Change</span>
              </button>
              <button
                type="button"
                disabled={!canApproveSeparation}
                onClick={() => handleResolve('APPROVE_SEPARATION')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-fuchsia-600 hover:bg-fuchsia-500 text-white border border-fuchsia-500/50 transition disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
              >
                {submittingAction === 'APPROVE_SEPARATION' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GitFork className="w-3.5 h-3.5" />
                )}
                <span>Approve Alias Separation</span>
              </button>
            </div>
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
