"use client";

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  GitFork,
  Loader2,
  Scissors,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  analyzeAliasGraph,
  simulateAliasRemoval,
  type AliasEdgeSnapshot,
  type AliasGraphAnalysis,
  type AliasNodeSource,
  type AliasReviewAction,
  type AnalyzedAliasEdge,
  type HydratedAliasNode,
  type HydratedAliasProfiles,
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

function formatSourceLabel(source: AliasNodeSource): string {
  if (source === 'usaw') return 'USAW';
  if (source === 'iwf') return 'IWF';
  return 'OWLCMS';
}

function sourceBadgeClasses(source: AliasNodeSource): string {
  if (source === 'usaw') {
    return 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30';
  }
  if (source === 'iwf') {
    return 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30';
  }
  return 'bg-violet-500/15 text-violet-800 dark:text-violet-300 border-violet-500/30';
}

function formatNodeIdentifier(node: HydratedAliasNode): string {
  if (node.source === 'usaw') {
    return node.membershipNumber
      ? `Member #${node.membershipNumber}`
      : `u-${node.dbId}`;
  }
  if (node.source === 'iwf') {
    return node.iwfLifterId ? `ID #${node.iwfLifterId}` : `db #${node.dbId}`;
  }
  return `owlcms/${node.dbId}`;
}

function formatNodeBadgeLabel(node: HydratedAliasNode): string {
  return `${formatSourceLabel(node.source)} • ${formatNodeIdentifier(node)}`;
}

function formatNodeInlineLabel(node: HydratedAliasNode): string {
  const badge = formatNodeBadgeLabel(node);
  if (node.name) {
    return `${node.name} (${badge})`;
  }
  return badge;
}

function getSport80ProfileUrl(node: HydratedAliasNode): string | null {
  if (node.sport80Url) return safeHttpUrl(node.sport80Url);
  if (node.source === 'usaw' && node.internalId) {
    return `https://usaweightlifting.sport80.com/public/rankings/member/${encodeURIComponent(node.internalId)}`;
  }
  return null;
}

function formatShortDate(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

function formatConflictCategoryLabel(raw?: string | null): string {
  if (raw === 'shared_membership_number') {
    return 'Shared Membership Number Alert';
  }
  if (raw === 'conflicting_shard_write') {
    return 'Conflicting Profile Build Alert';
  }
  return raw ? raw.replace(/_/g, ' ') : 'Membership & Profile Conflict Alert';
}

function shortAliasId(aliasId: string): string {
  return aliasId.length > 12 ? `${aliasId.slice(0, 8)}…` : aliasId;
}

interface ConnectionMapProps {
  analysis: AliasGraphAnalysis;
  selectedAliasIds: string[];
  isPending: boolean;
  onToggleAlias: (aliasId: string) => void;
}

function ProfileConnectionMap({
  analysis,
  selectedAliasIds,
  isPending,
  onToggleAlias,
}: ConnectionMapProps) {
  const [hoveredAliasId, setHoveredAliasId] = useState<string | null>(null);
  const selectedSet = useMemo(() => new Set(selectedAliasIds), [selectedAliasIds]);

  const layout = useMemo(() => {
    const activeSources = (['usaw', 'iwf', 'owlcms'] as const).filter(
      (source) => analysis.nodesBySource[source].length > 0
    );

    // Align IWF & OWLCMS nodes to the same row as their associated USAW profile
    // by checking components after removing the sole/first bridge edge (if any).
    const usawRowIndex = new Map<string, number>();
    analysis.nodesBySource.usaw.forEach((n, idx) => usawRowIndex.set(n.key, idx));

    const preferredRowByNode = new Map<string, number>();
    const splitEdgeId =
      analysis.soleBridgeAliasId || analysis.singleCutAliasIds[0] || null;
    if (splitEdgeId && analysis.nodesBySource.usaw.length >= 2) {
      const sim = simulateAliasRemoval(analysis, [splitEdgeId]);
      sim.groups.forEach((group) => {
        const anchorUsaw = group.usaw[0];
        if (!anchorUsaw) return;
        const rowIdx = usawRowIndex.get(anchorUsaw.key);
        if (rowIdx === undefined) return;
        group.nodes.forEach((n) => preferredRowByNode.set(n.key, rowIdx));
      });
    }

    const columns: Array<{
      source: AliasNodeSource;
      nodes: HydratedAliasNode[];
    }> = activeSources.map((source) => {
      const list = [...analysis.nodesBySource[source]];
      if (source !== 'usaw' && preferredRowByNode.size > 0) {
        list.sort((a, b) => {
          const rA = preferredRowByNode.get(a.key) ?? 999;
          const rB = preferredRowByNode.get(b.key) ?? 999;
          if (rA !== rB) return rA - rB;
          return a.dbId - b.dbId;
        });
      }
      return { source, nodes: list };
    });

    const width = 860;
    const nodeW = 216;
    const nodeH = 58;
    const headerH = 32;
    const rowGap = 36;
    const padX = 24;
    const padBottom = 38;
    const maxRows = Math.max(1, ...columns.map((c) => c.nodes.length));
    const height = headerH + maxRows * (nodeH + rowGap) + padBottom;

    const colCenters: number[] =
      columns.length === 1
        ? [width / 2]
        : columns.length === 2
          ? [padX + nodeW / 2, width - padX - nodeW / 2]
          : [padX + nodeW / 2, width / 2, width - padX - nodeW / 2];

    const positions = new Map<
      string,
      { x: number; y: number; colIdx: number; rowIdx: number; node: HydratedAliasNode }
    >();

    columns.forEach((col, colIdx) => {
      const cx = colCenters[colIdx];
      const totalColHeight =
        col.nodes.length * nodeH + Math.max(0, col.nodes.length - 1) * rowGap;
      const availableHeight = maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap;
      const offsetY = headerH + 14 + (availableHeight - totalColHeight) / 2;

      col.nodes.forEach((node, rowIdx) => {
        const cy = offsetY + rowIdx * (nodeH + rowGap) + nodeH / 2;
        positions.set(node.key, { x: cx, y: cy, colIdx, rowIdx, node });
      });
    });

    return { width, height, nodeW, nodeH, columns, colCenters, positions };
  }, [analysis]);

  const edgePaths = useMemo(() => {
    const { positions, nodeW, nodeH } = layout;
    return analysis.edges
      .map((analyzed) => {
        if (analyzed.nodeKeys.length < 2) return null;
        const pA = positions.get(analyzed.nodeKeys[0]);
        const pB = positions.get(analyzed.nodeKeys[1]);
        if (!pA || !pB) return null;

        // Order left-to-right for clean anchor points
        const [left, right] = pA.x <= pB.x ? [pA, pB] : [pB, pA];
        const sameCol = left.colIdx === right.colIdx;
        const skipsMiddleCol = Math.abs(right.colIdx - left.colIdx) >= 2;

        let x1: number;
        let y1: number;
        let x2: number;
        let y2: number;
        let cx: number;
        let cy: number;

        if (sameCol) {
          x1 = left.x + nodeW / 2;
          y1 = left.y;
          x2 = right.x + nodeW / 2;
          y2 = right.y;
          cx = x1 + 48;
          cy = (y1 + y2) / 2;
        } else if (skipsMiddleCol) {
          // Arc USAW <-> OWLCMS gently above Row 0 or below lower rows so it doesn't cross through IWF boxes
          const bowUp = left.rowIdx === 0 && right.rowIdx === 0;
          const bowDir = bowUp ? -1 : 1;
          x1 = left.x + nodeW / 2;
          y1 = left.y + bowDir * (nodeH * 0.28);
          x2 = right.x - nodeW / 2;
          y2 = right.y + bowDir * (nodeH * 0.28);
          cx = (x1 + x2) / 2;
          cy =
            Math.abs(y1 - y2) < 10
              ? y1 + bowDir * 52
              : (y1 + y2) / 2 + bowDir * 24;
        } else {
          x1 = left.x + nodeW / 2;
          y1 = left.y;
          x2 = right.x - nodeW / 2;
          y2 = right.y;
          cx = (x1 + x2) / 2;
          cy = (y1 + y2) / 2;
        }

        const d = `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
        // Midpoint of quadratic Bezier at t = 0.5
        const midX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
        const midY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;

        return { analyzed, d, midX, midY };
      })
      .filter(
        (
          entry
        ): entry is {
          analyzed: AnalyzedAliasEdge;
          d: string;
          midX: number;
          midY: number;
        } => Boolean(entry)
      );
  }, [analysis.edges, layout]);

  if (edgePaths.length === 0) return null;

  return (
    <section className="p-3.5 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h3 className="text-xs font-bold text-app-primary">
            Profile Connection Map
          </h3>
          <p className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5">
            Visual layout of how these profiles are currently linked into one combined athlete page.
            {isPending ? ' Click any connection line to toggle it for removal.' : ''}
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap text-[10px] text-app-tertiary dark:text-app-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 bg-slate-400/70" />
            100% link
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
            <span className="inline-block w-4 h-0.5 border-t-2 border-dashed border-amber-400" />
            Bridge / Mismatch / &lt;100%
          </span>
          <span className="inline-flex items-center gap-1.5 text-fuchsia-800 dark:text-fuchsia-300">
            <span className="inline-block w-4 h-0.5 border-t-2 border-dashed border-fuchsia-400" />
            Selected to sever
          </span>
        </div>
      </div>

      <div className="w-full overflow-x-auto rounded-lg border border-app-primary dark:border-white/5 bg-app-primary dark:bg-slate-950/50 p-2">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="w-full min-w-[640px] h-auto select-none"
          role="img"
          aria-label="Profile connection map showing linked USAW, IWF, and OWLCMS profiles"
        >
          {/* Column headers */}
          {layout.columns.map((col, idx) => (
            <text
              key={`col-header-${col.source}`}
              x={layout.colCenters[idx]}
              y={18}
              textAnchor="middle"
              className="fill-[var(--text-tertiary)] dark:fill-slate-400 text-[10px] font-bold uppercase tracking-wider"
            >
              {formatSourceLabel(col.source)} ({col.nodes.length})
            </text>
          ))}

          {/* Connection lines (draw normal links first, highlighted/selected on top) */}
          {[...edgePaths]
            .sort((a, b) => {
              const rank = (e: AnalyzedAliasEdge) =>
                selectedSet.has(e.aliasId)
                  ? 3
                  : e.aliasId === hoveredAliasId
                    ? 2
                    : e.isSoleBridge ||
                        e.separatesUsawProfiles ||
                        e.hasNameMismatch ||
                        (e.confidence !== null && e.confidence < 100)
                      ? 1
                      : 0;
              return rank(a.analyzed) - rank(b.analyzed);
            })
            .map(({ analyzed, d, midX, midY }) => {
              const isSelected = selectedSet.has(analyzed.aliasId);
              const isHovered = analyzed.aliasId === hoveredAliasId;
              const isSuspect =
                analyzed.isSoleBridge ||
                analyzed.separatesUsawProfiles ||
                analyzed.hasNameMismatch ||
                (analyzed.confidence !== null && analyzed.confidence < 100);

              const strokeClass = isSelected
                ? 'stroke-fuchsia-700 dark:stroke-fuchsia-400'
                : isSuspect
                  ? 'stroke-amber-700 dark:stroke-amber-400'
                  : 'stroke-slate-500';
              const strokeWidth = isSelected
                ? 3.2
                : isHovered
                  ? 2.8
                  : isSuspect
                    ? 2.4
                    : 1.6;
              const dashArray = isSelected
                ? '7 4'
                : isSuspect
                  ? '5 3'
                  : undefined;

              const pillLabel = analyzed.isSoleBridge
                ? `${analyzed.confidence != null ? `${analyzed.confidence}% ` : ''}Bridge`
                : analyzed.confidence != null
                  ? `${analyzed.confidence}%`
                  : 'Link';
              const pillW = Math.max(38, pillLabel.length * 6.4 + 12);

              return (
                <g
                  key={`svg-edge-${analyzed.aliasId}`}
                  onClick={() => {
                    if (isPending) onToggleAlias(analyzed.aliasId);
                  }}
                  onMouseEnter={() => setHoveredAliasId(analyzed.aliasId)}
                  onMouseLeave={() => setHoveredAliasId(null)}
                  className={isPending ? 'cursor-pointer' : 'cursor-default'}
                >
                  {/* Wide invisible hit target for easy clicking */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                  />
                  <path
                    d={d}
                    fill="none"
                    className={strokeClass}
                    strokeWidth={strokeWidth}
                    strokeDasharray={dashArray}
                    strokeOpacity={isSelected || isHovered || isSuspect ? 0.95 : 0.55}
                  />
                  <rect
                    x={midX - pillW / 2}
                    y={midY - 9}
                    width={pillW}
                    height={18}
                    rx={9}
                    className={[strokeClass, isSelected
                      ? 'fill-fuchsia-50 dark:fill-fuchsia-950'
                      : isSuspect ? 'fill-amber-50 dark:fill-amber-950' : 'fill-[var(--bg-secondary)] dark:fill-slate-900'
                    ].join(' ')}
                    strokeWidth={1}
                  />
                  <text
                    x={midX}
                    y={midY + 3.5}
                    textAnchor="middle"
                    className={isSelected
                      ? 'fill-fuchsia-900 dark:fill-fuchsia-200'
                      : isSuspect ? 'fill-amber-900 dark:fill-amber-200' : 'fill-[var(--text-primary)] dark:fill-slate-300'}
                    fontSize={9.5}
                    fontWeight={700}
                  >
                    {pillLabel}
                  </text>
                </g>
              );
            })}

          {/* Profile node cards */}
          {Array.from(layout.positions.values()).map(({ x, y, node }) => {
            const borderClass =
              node.source === 'usaw'
                ? 'stroke-sky-700 dark:stroke-sky-400'
                : node.source === 'iwf'
                  ? 'stroke-emerald-700 dark:stroke-emerald-400'
                  : 'stroke-violet-700 dark:stroke-violet-400';
            const displayName = node.name || formatNodeBadgeLabel(node);
            const truncatedName =
              displayName.length > 25
                ? `${displayName.slice(0, 24)}…`
                : displayName;
            const subParts: string[] = [formatNodeIdentifier(node)];
            if (node.birthYear) subParts.push(`b.${node.birthYear}`);
            if (node.meetCount != null) {
              subParts.push(
                `${node.meetCount} ${node.meetCount === 1 ? 'meet' : 'meets'}`
              );
            }

            return (
              <g key={`svg-node-${node.key}`}>
                <rect
                  x={x - layout.nodeW / 2}
                  y={y - layout.nodeH / 2}
                  width={layout.nodeW}
                  height={layout.nodeH}
                  rx={10}
                  className={"fill-[var(--bg-secondary)] dark:fill-slate-900 " + borderClass}
                  strokeOpacity={0.55}
                  strokeWidth={1.5}
                />
                <text
                  x={x - layout.nodeW / 2 + 12}
                  y={y - 6}
                  className="fill-[var(--text-primary)] dark:fill-slate-50"
                  fontSize={11.5}
                  fontWeight={700}
                >
                  {truncatedName}
                </text>
                <text
                  x={x - layout.nodeW / 2 + 12}
                  y={y + 13}
                  className="fill-[var(--text-tertiary)] dark:fill-slate-400"
                  fontSize={9.5}
                >
                  {subParts.join(' • ')}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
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
  const fallbackUsawProfiles = useMemo(
    () =>
      Array.isArray(evidence.usaw_profiles)
        ? evidence.usaw_profiles.filter(isRecord)
        : [],
    [evidence.usaw_profiles]
  );
  const fallbackIwfProfiles = useMemo(
    () =>
      Array.isArray(evidence.iwf_profiles)
        ? evidence.iwf_profiles.filter(isRecord)
        : [],
    [evidence.iwf_profiles]
  );
  const fallbackOwlcmsProfiles = useMemo(
    () =>
      Array.isArray(evidence.owlcms_profiles)
        ? evidence.owlcms_profiles.filter(isRecord)
        : [],
    [evidence.owlcms_profiles]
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
  const hydratedProfiles = useMemo(() => {
    const raw = evidence.hydrated_profiles;
    if (!isRecord(raw)) return null;
    return {
      usaw: isRecord(raw.usaw)
        ? (raw.usaw as Record<string, HydratedAliasNode>)
        : {},
      iwf: isRecord(raw.iwf)
        ? (raw.iwf as Record<string, HydratedAliasNode>)
        : {},
      owlcms: isRecord(raw.owlcms)
        ? (raw.owlcms as Record<string, HydratedAliasNode>)
        : {},
    } satisfies HydratedAliasProfiles;
  }, [evidence.hydrated_profiles]);

  const analysis = useMemo(
    () =>
      analyzeAliasGraph(
        aliasEdges,
        hydratedProfiles,
        fallbackUsawProfiles,
        fallbackIwfProfiles,
        fallbackOwlcmsProfiles
      ),
    [
      aliasEdges,
      hydratedProfiles,
      fallbackUsawProfiles,
      fallbackIwfProfiles,
      fallbackOwlcmsProfiles,
    ]
  );

  const candidateAliasId = readEntityId(
    evidence,
    'candidate_alias_id',
    'alias_id'
  );
  const edgeIds = useMemo(
    () => analysis.edges.map((edge) => edge.aliasId),
    [analysis.edges]
  );
  const [selectedAliasIds, setSelectedAliasIds] = useState<string[]>(() => {
    if (candidateAliasId && edgeIds.includes(candidateAliasId)) {
      return [candidateAliasId];
    }
    return edgeIds.length === 1 ? [edgeIds[0]] : [];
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
    setSelectedAliasIds((current) => {
      const valid = current.filter((id) => edgeIds.includes(id));
      if (valid.length > 0) return valid;
      if (candidateAliasId && edgeIds.includes(candidateAliasId)) {
        return [candidateAliasId];
      }
      return edgeIds.length === 1 ? [edgeIds[0]] : [];
    });
  }, [candidateAliasId, edgeIds]);

  const toggleAliasId = (aliasId: string) => {
    setSelectedAliasIds((current) =>
      current.includes(aliasId)
        ? current.filter((id) => id !== aliasId)
        : [...current, aliasId]
    );
  };

  const simulation = useMemo(() => {
    if (selectedAliasIds.length === 0) return null;
    return simulateAliasRemoval(analysis, selectedAliasIds);
  }, [analysis, selectedAliasIds]);

  const isTransitiveCollision = item.category === 'usaw_transitive_collision';
  const sourceType = readText(evidence, 'source_type');
  const isConflictAlertPromotion =
    !isTransitiveCollision && sourceType === 'conflict_alert';
  const sourceConflictCategory = readText(evidence, 'source_conflict_category');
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

  const selectedAnalyzedEdges = useMemo(
    () => analysis.edges.filter((e) => selectedAliasIds.includes(e.aliasId)),
    [analysis.edges, selectedAliasIds]
  );

  const isPending = item.status === 'PENDING' && !resolutionSummary;
  const trimmedReason = reason.trim();
  const canApproveSeparation =
    isPending &&
    analysis.edges.length > 0 &&
    selectedAliasIds.length > 0 &&
    Boolean(trimmedReason) &&
    submittingAction === null;
  const canVerifyNoChange =
    isPending && Boolean(trimmedReason) && submittingAction === null;

  const handleResolve = async (action: AliasReviewAction) => {
    if (!trimmedReason) {
      setErrorMessage('Enter a brief resolution reason before continuing.');
      return;
    }
    if (action === 'APPROVE_SEPARATION' && selectedAliasIds.length === 0) {
      setErrorMessage('Select at least one profile link to sever first.');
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
          selectedAliasIds:
            action === 'APPROVE_SEPARATION' ? selectedAliasIds : [],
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

      const removedCount =
        typeof payload.removed_count === 'number'
          ? payload.removed_count
          : selectedAliasIds.length;
      const singleLabel =
        selectedAnalyzedEdges.length === 1
          ? selectedAnalyzedEdges[0].nodes.map(formatNodeInlineLabel).join(' ↔ ')
          : null;
      const parts: string[] = [
        action === 'APPROVE_SEPARATION'
          ? singleLabel
            ? `Link severed (${singleLabel})`
            : `${removedCount} profile link${removedCount === 1 ? '' : 's'} severed atomically`
          : 'Verified no change (all profile links preserved)',
      ];
      if (
        typeof payload.shards_enqueued === 'number' &&
        payload.shards_enqueued > 0
      ) {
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

  const profileSourceSections = (['usaw', 'iwf', 'owlcms'] as const).filter(
    (source) => analysis.nodesBySource[source].length > 0
  );

  return (
    <article className="card-primary space-y-4 p-5 rounded-2xl border-l-2 border-l-fuchsia-500 shadow-lg hover:shadow-xl dark:shadow-2xl dark:shadow-black/60">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-bold text-app-primary">
              {item.title}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                isConflictAlertPromotion
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                  : 'bg-fuchsia-500/15 text-fuchsia-800 dark:text-fuchsia-300 border-fuchsia-500/30'
              }`}
            >
              {isTransitiveCollision
                ? 'Automatic Transitive Collision'
                : isConflictAlertPromotion
                  ? 'Promoted from Conflict Alert'
                  : 'Reported Combined Profile'}
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                item.status === 'PENDING' && !resolutionSummary
                  ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                  : item.status === 'APPROVED' ||
                      item.status === 'RESOLVED' ||
                      resolutionSummary
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30'
              }`}
            >
              Status: {resolutionSummary ? 'RESOLVED' : item.status}
            </span>
          </div>
          <p className="text-[11px] text-app-tertiary dark:text-app-muted flex items-center gap-2 flex-wrap">
            <span>Staged {formatEasternDateTime(item.created_at)}</span>
            <span>•</span>
            <span>
              {analysis.nodes.length} connected profile
              {analysis.nodes.length === 1 ? '' : 's'}
            </span>
            <span>•</span>
            <span>
              {analysis.edges.length} cross-federation link
              {analysis.edges.length === 1 ? '' : 's'}
            </span>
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

      {/* 3-Column Operational Brief */}
      <div className="p-3.5 rounded-xl bg-fuchsia-500/[0.03] border border-fuchsia-500/20">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <section className="p-3 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-sky-800 dark:text-sky-400 tracking-wider">
              1. Current Profile State
            </h3>
            {!isTransitiveCollision ? (
              <div className="space-y-2 text-app-secondary leading-relaxed">
                {identityUnresolved ? (
                  <p className="text-amber-800 dark:text-amber-300">
                    The reported identifiers could not be uniquely matched to a
                    single USAW lifter record at staging, so no profile links
                    were snapshotted. Inspect manually or mark Verify No Change.
                  </p>
                ) : (
                  <p>
                    Currently merging{' '}
                    <strong className="text-app-primary">
                      {analysis.nodesBySource.usaw.length} USAW
                    </strong>
                    {analysis.nodesBySource.iwf.length > 0 ? (
                      <>
                        ,{' '}
                        <strong className="text-app-primary">
                          {analysis.nodesBySource.iwf.length} IWF
                        </strong>
                      </>
                    ) : null}
                    {analysis.nodesBySource.owlcms.length > 0 ? (
                      <>
                        , and{' '}
                        <strong className="text-app-primary">
                          {analysis.nodesBySource.owlcms.length} OWLCMS
                        </strong>
                      </>
                    ) : null}{' '}
                    profile record{analysis.nodes.length === 1 ? '' : 's'} via{' '}
                    {analysis.edges.length} link
                    {analysis.edges.length === 1 ? '' : 's'}.
                  </p>
                )}
                {analysis.soleBridgeAliasId && (
                  <p className="text-emerald-800 dark:text-emerald-300">
                    A single bridge link connects the conflicting USAW profiles.
                    Severing it cleanly separates them into independent athletes.
                  </p>
                )}
                {targetLifterId || targetMembershipNumber || targetInternalId ? (
                  <p>
                    Reported profile evidence: lifter #{targetLifterId || 'unknown'},
                    membership #{targetMembershipNumber || 'unassigned'}, Sport80
                    profile #{targetInternalId || 'unknown'}.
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
                    {bridgeEntityType || 'a bridge profile'}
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

          <section className="p-3 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-amber-800 dark:text-amber-400 tracking-wider">
              2. Why This Was Flagged
            </h3>
            {isConflictAlertPromotion ? (
              <div className="space-y-2 text-app-secondary leading-relaxed">
                <p>
                  Promoted by an administrator from a{' '}
                  <strong className="text-app-primary">
                    {formatConflictCategoryLabel(sourceConflictCategory)}
                  </strong>{' '}
                  to inspect and untangle cross-federation profile links.
                </p>
                {itemNotes && (
                  <p className="text-app-primary border-l-2 border-amber-500/40 pl-2">
                    &ldquo;{itemNotes}&rdquo;
                  </p>
                )}
              </div>
            ) : !isTransitiveCollision ? (
              <div className="space-y-2 text-app-secondary leading-relaxed">
                <p>
                  {issueTicketNumber
                    ? `Issue ticket ${issueTicketNumber}`
                    : issueTicketId
                      ? `Issue ticket ${issueTicketId}`
                      : 'A user report'}
                  {issueTicketItemId ? ` (item ${issueTicketItemId})` : ''} flagged
                  that an official profile attached to this combined athlete page
                  belongs to a different person.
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
                    className="inline-flex items-center gap-1.5 font-semibold text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300"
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
                      <dt className="text-app-tertiary dark:text-app-muted">Attempted confidence</dt>
                      <dd className="text-app-primary font-semibold">
                        {attemptedConfidence}%
                      </dd>
                    </>
                  )}
                  {linker && (
                    <>
                      <dt className="text-app-tertiary dark:text-app-muted">Proposing linker</dt>
                      <dd className="text-app-primary break-words">{linker}</dd>
                    </>
                  )}
                  {algorithmVersion && (
                    <>
                      <dt className="text-app-tertiary dark:text-app-muted">Algorithm version</dt>
                      <dd className="text-app-primary break-words">
                        {algorithmVersion}
                      </dd>
                    </>
                  )}
                </dl>
              </div>
            )}
          </section>

          <section className="p-3 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2">
            <h3 className="text-[10px] uppercase font-bold text-emerald-800 dark:text-emerald-400 tracking-wider">
              3. Administrative Decision Impact
            </h3>
            <div className="space-y-2 text-app-secondary leading-relaxed">
              <p>
                <strong className="text-app-primary">
                  Approve Alias Separation
                </strong>{' '}
                severs all selected link(s) in one atomic transaction, prevents
                automatic re-linking for each severed pair, queues affected
                athlete profiles for rebuilding, and closes this review (and any
                linked issue ticket).
              </p>
              <p>
                <strong className="text-app-primary">Verify No Change</strong>{' '}
                keeps all existing profile links intact and closes this review
                without separating the athletes.
              </p>
            </div>
          </section>
        </div>
      </div>

      {/* All Connected Profiles Across Federations */}
      {profileSourceSections.length > 0 && (
        <section className="p-3.5 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h3 className="text-xs font-bold text-app-primary">
                Connected Profiles Across Federations
              </h3>
              <p className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5">
                Live athlete records across USAW, IWF, and OWLCMS currently tied together in this link graph.
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-[10px]">
              {profileSourceSections.map((source) => (
                <span
                  key={`count-${source}`}
                  className={`px-2 py-0.5 rounded font-semibold border ${sourceBadgeClasses(source)}`}
                >
                  {analysis.nodesBySource[source].length} {formatSourceLabel(source)}
                </span>
              ))}
            </div>
          </div>

          <div
            className={`grid grid-cols-1 gap-3 ${
              profileSourceSections.length >= 3
                ? 'lg:grid-cols-3'
                : profileSourceSections.length === 2
                  ? 'md:grid-cols-2'
                  : ''
            }`}
          >
            {profileSourceSections.map((source) => (
              <div key={`group-${source}`} className="space-y-2">
                <div className="text-[10px] uppercase font-bold tracking-wider text-app-tertiary dark:text-app-muted">
                  {formatSourceLabel(source)} Profiles
                </div>
                <div className="space-y-2">
                  {analysis.nodesBySource[source].map((node) => {
                    const sport80Url = getSport80ProfileUrl(node);
                    const officialBioUrl = safeHttpUrl(node.officialBioUrl);
                    const recentMeets = node.recentMeets || [];
                    return (
                    <div
                      key={node.key}
                      className="p-3 rounded-lg border border-app-primary bg-app-primary dark:bg-white/[0.02] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-app-primary text-xs truncate">
                          {node.name || formatNodeBadgeLabel(node)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${sourceBadgeClasses(node.source)}`}
                        >
                          {formatNodeBadgeLabel(node)}
                        </span>
                      </div>

                      <dl className="text-[10px] grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-0.5">
                        {node.birthYear && (
                          <>
                            <dt className="text-app-tertiary dark:text-app-muted">Birth Year</dt>
                            <dd className="text-app-secondary">
                              {node.birthYear}
                              {node.gender ? ` • ${node.gender}` : ''}
                            </dd>
                          </>
                        )}
                        {!node.birthYear && node.gender && (
                          <>
                            <dt className="text-app-tertiary dark:text-app-muted">Gender</dt>
                            <dd className="text-app-secondary">{node.gender}</dd>
                          </>
                        )}
                        {node.source === 'usaw' && (
                          <>
                            <dt className="text-app-tertiary dark:text-app-muted">Membership</dt>
                            <dd className="text-app-secondary">
                              {node.membershipNumber || 'Unassigned'}
                            </dd>
                            <dt className="text-app-tertiary dark:text-app-muted">Sport80</dt>
                            <dd className="text-app-secondary">
                              {node.internalId && sport80Url ? (
                                <a
                                  href={sport80Url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-semibold text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300"
                                >
                                  <span>#{node.internalId}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              ) : (
                                node.internalId || 'Unavailable'
                              )}
                            </dd>
                          </>
                        )}
                        {node.source === 'iwf' && (
                          <>
                            {node.iwfLifterId && (
                              <>
                                <dt className="text-app-tertiary dark:text-app-muted">IWF Registry ID</dt>
                                <dd className="text-app-secondary">
                                  #{node.iwfLifterId}
                                </dd>
                              </>
                            )}
                            {(node.countryName || node.countryCode) && (
                              <>
                                <dt className="text-app-tertiary dark:text-app-muted">Country</dt>
                                <dd className="text-app-secondary">
                                  {node.countryName
                                    ? node.countryCode
                                      ? `${node.countryName} (${node.countryCode})`
                                      : node.countryName
                                    : node.countryCode}
                                </dd>
                              </>
                            )}
                          </>
                        )}
                        {node.source === 'owlcms' && node.membershipNumber && (
                          <>
                            <dt className="text-app-tertiary dark:text-app-muted">Membership</dt>
                            <dd className="text-app-secondary">
                              {node.membershipNumber}
                            </dd>
                          </>
                        )}
                        {node.clubName && (
                          <>
                            <dt className="text-app-tertiary dark:text-app-muted">Club</dt>
                            <dd className="text-app-secondary truncate">
                              {node.clubName}
                            </dd>
                          </>
                        )}
                        {node.meetCount != null && (
                          <>
                            <dt className="text-app-tertiary dark:text-app-muted">Results</dt>
                            <dd className="text-app-secondary">
                              {node.meetCount} meet{node.meetCount === 1 ? '' : 's'}
                            </dd>
                          </>
                        )}
                      </dl>

                      {node.source === 'owlcms' && recentMeets.length > 0 && (
                        <div className="pt-1 border-t border-app-primary dark:border-white/5 space-y-1">
                          <div className="text-[9px] uppercase font-bold tracking-wider text-app-tertiary dark:text-app-muted">
                            OWLCMS Meets
                          </div>
                          <ul className="space-y-0.5">
                            {recentMeets.slice(0, 3).map((meet) => {
                              const dateLabel = formatShortDate(meet.date);
                              return (
                                <li key={`${node.key}-meet-${meet.meetId}`}>
                                  <Link
                                    href={meet.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[10px] font-medium text-violet-800 dark:text-violet-300 hover:text-violet-900 dark:hover:text-violet-200 max-w-full"
                                  >
                                    <span className="truncate">
                                      {meet.meetName || `OWLCMS Meet #${meet.meetId}`}
                                      {dateLabel ? ` (${dateLabel})` : ''}
                                    </span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                  </Link>
                                </li>
                              );
                            })}
                          </ul>
                          {recentMeets.length > 3 && (
                            <p className="text-[9px] text-app-tertiary dark:text-app-muted">
                              +{recentMeets.length - 3} more OWLCMS meet
                              {recentMeets.length - 3 === 1 ? '' : 's'}
                            </p>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-3 flex-wrap pt-0.5">
                        {node.profileUrl && (
                          <Link
                            href={node.profileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300"
                          >
                            <span>OWLanalytics: {node.profileUrl}</span>
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                        {sport80Url && (
                          <a
                            href={sport80Url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300"
                          >
                            <span>Official Sport80 Profile</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {officialBioUrl && (
                          <a
                            href={officialBioUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-300"
                          >
                            <span>Official IWF Bio</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Visual Connection Map */}
      {analysis.edges.length > 0 && analysis.nodes.length >= 2 && (
        <ProfileConnectionMap
          analysis={analysis}
          selectedAliasIds={selectedAliasIds}
          isPending={isPending}
          onToggleAlias={toggleAliasId}
        />
      )}

      {/* Prioritized Plain-English Link Selector */}
      <section className="p-3.5 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h3 className="text-xs font-bold text-app-primary">
              Cross-Federation Profile Links
            </h3>
            <p className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5">
              Each link merges two federation or competition-system profiles onto
              the same combined athlete page. Check one or more incorrect links
              to sever them together (ordered with bridge and mismatched links
              first).
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isPending && selectedAliasIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedAliasIds([])}
                className="px-2 py-0.5 rounded text-[10px] font-semibold border border-app-primary bg-app-secondary text-app-secondary hover:bg-app-surface transition cursor-pointer"
              >
                Clear selection ({selectedAliasIds.length})
              </button>
            )}
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold border border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-800 dark:text-fuchsia-300">
              {analysis.edges.length} link{analysis.edges.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {analysis.requiresMultipleCuts && (
          <div className="p-3 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-800 dark:text-amber-300" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Multiple links currently bridge these USAW profiles.
              </p>
              <p className="text-[11px] text-amber-900 dark:text-amber-200/90">
                Check 2 or more links below until the After-Separation Preview
                confirms a clean split, then approve once to sever them
                atomically.
              </p>
            </div>
          </div>
        )}

        {analysis.edges.length === 0 ? (
          <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">No actionable profile links staged.</p>
              <p className="text-[11px] mt-0.5">
                {identityUnresolved
                  ? 'The reported profile could not be uniquely matched to a USAW lifter. You can still finalize this review with Verify No Change after investigating.'
                  : candidateAliasId
                    ? `Evidence references link ${candidateAliasId}, but its details were not snapshotted.`
                    : 'No active cross-federation profile links were found when staged.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {analysis.edges.map((analyzed) => {
              const { aliasId, edge, nodes, confidence } = analyzed;
              const selected = selectedAliasIds.includes(aliasId);
              const evaluations = Array.isArray(edge.matching_evaluations)
                ? edge.matching_evaluations
                : [];
              const isLowConfidence = confidence !== null && confidence < 100;

              return (
                <label
                  key={aliasId}
                  className={`flex items-start gap-3 p-3 rounded-lg border transition ${
                    isPending ? 'cursor-pointer' : 'cursor-default opacity-80'
                  } ${
                    selected
                      ? 'border-fuchsia-500/70 bg-fuchsia-500/10'
                      : analyzed.isSoleBridge || analyzed.hasNameMismatch
                        ? 'border-amber-500/40 bg-amber-500/[0.05] hover:bg-amber-500/[0.08]'
                        : 'border-app-primary bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <input
                    type="checkbox"
                    name={`alias-edge-${item.id}`}
                    value={aliasId}
                    checked={selected}
                    disabled={!isPending}
                    onChange={() => toggleAliasId(aliasId)}
                    className="mt-1 accent-fuchsia-500 rounded"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {/* Human-readable endpoint pair */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {nodes.map((node, index) => (
                          <React.Fragment key={`${aliasId}-${node.key}`}>
                            {index > 0 && (
                              <ArrowLeftRight className="w-3.5 h-3.5 text-app-tertiary dark:text-app-muted shrink-0" />
                            )}
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-app-primary dark:bg-white/[0.04] border border-app-primary dark:border-white/10 text-xs">
                              <span
                                className={`px-1 py-0.5 rounded text-[9px] font-bold border ${sourceBadgeClasses(node.source)}`}
                              >
                                {formatSourceLabel(node.source)}
                              </span>
                              <span className="font-semibold text-app-primary">
                                {node.name || formatNodeIdentifier(node)}
                              </span>
                              {node.name && (
                                <span className="text-[10px] text-app-tertiary dark:text-app-muted">
                                  {formatNodeIdentifier(node)}
                                </span>
                              )}
                            </span>
                          </React.Fragment>
                        ))}
                      </div>

                      {/* Diagnostic badges */}
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                        {analyzed.isSoleBridge && (
                          <span className="px-1.5 py-0.5 rounded font-semibold border border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                            Sole Bridge Link
                          </span>
                        )}
                        {!analyzed.isSoleBridge &&
                          analyzed.fullySeparatesAllUsaw && (
                            <span className="px-1.5 py-0.5 rounded font-semibold border border-emerald-500/40 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                              Separates USAW Profiles
                            </span>
                          )}
                        {analyzed.hasNameMismatch && (
                          <span className="px-1.5 py-0.5 rounded font-semibold border border-rose-500/40 bg-rose-500/15 text-rose-800 dark:text-rose-300">
                            Name Mismatch
                          </span>
                        )}
                        {confidence !== null && (
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold border ${
                              isLowConfidence
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                : 'border-app-primary bg-app-secondary text-app-secondary'
                            }`}
                          >
                            Confidence {confidence}%
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded border ${
                            edge.manual_override
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                              : 'border-app-primary bg-app-secondary text-app-tertiary dark:text-app-muted'
                          }`}
                        >
                          {edge.manual_override
                            ? 'Manual override'
                            : 'Automatic link'}
                        </span>
                        {evaluations.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded border border-app-primary bg-app-secondary text-app-tertiary dark:text-app-muted">
                            {evaluations.length} matching evaluation
                            {evaluations.length === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Subtle metadata footer */}
                    <p
                      className="text-[10px] text-app-tertiary dark:text-app-muted flex items-center gap-2 flex-wrap"
                      title={`Full link ID: ${aliasId}`}
                    >
                      <span>Created {formatEasternDateTime(edge.created_at)}</span>
                      {edge.updated_at && edge.updated_at !== edge.created_at && (
                        <>
                          <span>•</span>
                          <span>
                            Updated {formatEasternDateTime(edge.updated_at)}
                          </span>
                        </>
                      )}
                      <span>•</span>
                      <span className="font-mono opacity-75">
                        ID {shortAliasId(aliasId)}
                      </span>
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
                              className="px-2 py-1.5 rounded border border-app-primary dark:border-white/5 bg-app-primary dark:bg-white/[0.02] text-[10px] text-app-tertiary dark:text-app-muted flex items-center gap-2 flex-wrap"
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
                                <span className="text-rose-800 dark:text-rose-300 font-semibold">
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

      {/* Live After-Separation Preview */}
      {isPending && simulation && selectedAnalyzedEdges.length > 0 && (
        <section
          className={`p-3.5 rounded-xl border space-y-2.5 ${
            simulation.isCleanSeparation
              ? 'border-emerald-500/35 bg-emerald-500/[0.06]'
              : 'border-amber-500/35 bg-amber-500/[0.06]'
          }`}
        >
          <div className="flex items-start gap-2">
            {simulation.isCleanSeparation ? (
              <Scissors className="w-4 h-4 shrink-0 mt-0.5 text-emerald-800 dark:text-emerald-300" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-800 dark:text-amber-300" />
            )}
            <div className="space-y-0.5">
              <h3
                className={`text-xs font-bold ${
                  simulation.isCleanSeparation
                    ? 'text-emerald-900 dark:text-emerald-200'
                    : 'text-amber-900 dark:text-amber-200'
                }`}
              >
                {simulation.isCleanSeparation
                  ? `Preview After Separation: Splits cleanly into ${simulation.groups.length} separate athlete profile${simulation.groups.length === 1 ? '' : 's'}`
                  : `Warning: Severing ${selectedAnalyzedEdges.length === 1 ? 'only this link' : `these ${selectedAnalyzedEdges.length} links`} will NOT separate the conflicting USAW profiles`}
              </h3>
              <p className="text-[11px] text-app-secondary">
                {simulation.isCleanSeparation
                  ? selectedAnalyzedEdges.length === 1
                    ? `Removing ${selectedAnalyzedEdges[0].nodes.map(formatNodeInlineLabel).join(' ↔ ')} produces the independent athlete pages below.`
                    : `Removing all ${selectedAnalyzedEdges.length} selected links atomically produces the independent athlete pages below.`
                  : `Even after removing the selected link${selectedAnalyzedEdges.length === 1 ? '' : 's'}, ${simulation.conflictingGroups[0]?.usaw.map((u) => u.name || `USAW #${u.dbId}`).join(' and ')} remain connected through another link. Check additional bridge links above until the split is clean.`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {simulation.groups.map((group, idx) => {
              const primaryLabel =
                group.usaw.length === 1
                  ? group.usaw[0].name || `USAW #${group.usaw[0].dbId}`
                  : group.usaw.length > 1
                    ? `Still Merged (${group.usaw.map((u) => u.name || `USAW #${u.dbId}`).join(' + ')})`
                    : group.nodes[0]?.name || `Standalone Profile ${idx + 1}`;
              return (
                <div
                  key={group.id}
                  className={`p-2.5 rounded-lg border text-[11px] space-y-1.5 ${
                    group.hasUsawConflict
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : 'border-app-primary dark:border-white/10 bg-app-primary dark:bg-slate-950/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-app-primary">
                      Athlete {idx + 1}: {primaryLabel}
                    </span>
                    {group.hasUsawConflict ? (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-500/20 text-amber-900 dark:text-amber-200 border border-amber-500/40">
                        Still Conflicting
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30">
                        Clean
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {group.nodes.map((node) => (
                      <span
                        key={`${group.id}-${node.key}`}
                        className={`px-1.5 py-0.5 rounded text-[10px] border ${sourceBadgeClasses(node.source)}`}
                      >
                        {formatNodeInlineLabel(node)}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Resolution Action Bar */}
      {resolutionSummary ? (
        <section className="p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 text-xs flex items-start gap-2">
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
              Resolution Reason <span className="text-rose-800 dark:text-rose-400">*</span>
            </label>
            <input
              id={`alias-reason-${item.id}`}
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submittingAction !== null}
              placeholder="Explain why this profile link is being severed or verified as correct..."
              className="w-full px-3 py-2 rounded-lg text-xs bg-app-secondary border border-app-primary text-app-primary placeholder:text-app-tertiary dark:placeholder:text-app-muted focus:outline-none focus:ring-1 focus:ring-fuchsia-500"
            />
          </div>

          {errorMessage && (
            <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-900 dark:text-rose-200 text-xs flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{errorMessage}</p>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 flex-wrap">
            <p className="text-[11px] text-app-tertiary dark:text-app-muted">
              {selectedAnalyzedEdges.length === 1
                ? `Selected to sever: ${selectedAnalyzedEdges[0].nodes.map(formatNodeInlineLabel).join(' ↔ ')}`
                : selectedAnalyzedEdges.length > 1
                  ? `${selectedAnalyzedEdges.length} profile links selected to sever atomically.`
                  : 'Check one or more profile links above (or click lines in the map) to enable separation, or enter a reason to verify no change.'}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!canVerifyNoChange}
                onClick={() => handleResolve('VERIFY_NO_CHANGE')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-app-primary bg-app-secondary text-app-primary hover:bg-app-surface transition disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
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
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-fuchsia-700 dark:bg-fuchsia-600 hover:bg-fuchsia-800 dark:hover:bg-fuchsia-500 text-white border border-fuchsia-500/50 transition disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
              >
                {submittingAction === 'APPROVE_SEPARATION' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <GitFork className="w-3.5 h-3.5" />
                )}
                <span>
                  {selectedAliasIds.length > 1
                    ? `Sever ${selectedAliasIds.length} Selected Links`
                    : 'Approve Alias Separation'}
                </span>
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {/* Raw Evidence Drawer */}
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
