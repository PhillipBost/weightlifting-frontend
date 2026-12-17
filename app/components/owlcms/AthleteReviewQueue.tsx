"use client";

import React, { useState, useEffect, useTransition } from 'react';
import { LocalhostBadge, LocalhostNotice, useIsLocalhost } from './LocalExecution';
import Link from 'next/link';
import {
  pollAdminScriptRun,
  cancelAdminScriptRun,
  isCancellableAdminScriptRunStatus,
  getAdminScriptRunStatusBadgeClass,
  AdminScriptRunRecord,
} from '@/lib/admin/pollAdminScriptRun';
import {
  Users,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  RefreshCw,
  ArrowRight,
  ShieldCheck,
  Building2,
  Calendar,
  Sparkles,
  Info,
  ExternalLink,
  Trophy,
  Scale,
  Dumbbell,
  Globe,
  GitFork,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Search,
  MessageSquare,
  X,
  FileText,
  Layers,
  Save,
  RotateCcw,
  History,
  Copy,
  UserPlus,
  Trash2,
  Play,
  Square,
  Repeat,
  Terminal
} from 'lucide-react';
import { AmbiguousReviewQueue } from './AmbiguousReviewQueue';
import { AliasDecoupleReviewCard } from './AliasDecoupleReviewCard';
import { IdentityConflictAlertCard } from './IdentityConflictAlertCard';
import { AthleteNameOverridesModal } from '../admin/AthleteNameOverridesModal';
import { getOfficialIwfMeetUrl } from '@/lib/utils/iwf-urls';
import {
  ALIAS_REVIEW_FILTER,
  IDENTITY_CONFLICT_FILTER,
  isAliasReviewCategory,
  isIdentityConflictCategory,
} from '@/lib/admin/aliasReview';

export type ReviewCategory = 'all' | 'homonym_split' | 'name_change_merge' | 'duplicate_profile' | 'data_hygiene_typo' | 'cross_federation' | 'iwf_duplicate' | typeof ALIAS_REVIEW_FILTER | typeof IDENTITY_CONFLICT_FILTER;
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'RESOLVED' | 'REJECTED' | 'ALL';

export interface AdminReviewItem {
  id: string;
  category: 'cross_federation' | 'homonym_split' | 'name_change_merge' | 'duplicate_profile' | 'data_hygiene_typo' | 'iwf_duplicate' | 'alias_decouple_review' | 'usaw_transitive_collision' | 'shared_membership_number' | 'conflicting_shard_write';
  status: string;
  title: string;
  primary_entity_type: string;
  primary_entity_id: number;
  candidate_entity_type: string | null;
  candidate_entity_id: number | null;
  confidence_score: number | null;
  evidence: Record<string, any>;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
}

function formatEasternDateTime(dateStr?: string | null): string {
  if (!dateStr) return '-';
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short'
      }).format(d);
    }
  } catch { }
  return dateStr;
}

function formatDisplayDate(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    const d = new Date(year, month, day);
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }
  return dateStr;
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length, n = b.length;
  const d: number[][] = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[m][n];
}

function isDuplicateOrTypo(primaryName?: string | null, candidateName?: string | null): boolean {
  if (!primaryName || !candidateName) return false;
  const p = primaryName.trim().toLowerCase(), c = candidateName.trim().toLowerCase();
  if (p === c || p.includes('@') || c.includes('@') || /\d/.test(p) || /\d/.test(c)) return true;
  const pParts = p.split(/\s+/), cParts = c.split(/\s+/);
  if (pParts.length > 1 && cParts.length > 1 && pParts[0] === cParts[0]) {
    const pLast = pParts.slice(1).join(' '), cLast = cParts.slice(1).join(' ');
    if (Math.abs(pLast.length - cLast.length) <= 2 && (pLast.includes(cLast) || cLast.includes(pLast))) return true;
    if (levenshteinDistance(pLast, cLast) <= 1) return true;
  }
  return false;
}

interface AthleteReviewQueueProps {
  onCountChange?: (count: number) => void;
  navigationTarget?: {
    category: ReviewCategory;
    search?: string;
    status?: ReviewStatus;
    nonce: number;
  } | null;
  onOpenTicket?: (ticketNumber: string) => void;
}

export function AthleteReviewQueue({
  onCountChange,
  navigationTarget,
  onOpenTicket,
}: AthleteReviewQueueProps) {
  const isLocalhost = useIsLocalhost();
  const [activeCategory, setActiveCategory] = useState<ReviewCategory>('all');
  const [selectedStatus, setSelectedStatus] = useState<ReviewStatus>('PENDING');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [limit] = useState<number>(10);
  const [homonymSubsegment, setHomonymSubsegment] = useState<'all' | 'clean' | 'contested'>('all');

  // Audit Modal state for clean partition batch reconciliation
  const [isAuditModalOpen, setIsAuditModalOpen] = useState<boolean>(false);
  const [auditLoading, setAuditLoading] = useState<boolean>(false);
  const [auditItems, setAuditItems] = useState<any[]>([]);
  const [selectedAuditIds, setSelectedAuditIds] = useState<Set<string>>(new Set());
  const [auditFilterText, setAuditFilterText] = useState<string>('');
  const [auditActing, setAuditActing] = useState<boolean>(false);
  const [recentBatch, setRecentBatch] = useState<{ id: string; count: number; date: string; ids: string[] } | null>(null);
  const [crossFedRefreshTick, setCrossFedRefreshTick] = useState<number>(0);

  const [items, setItems] = useState<AdminReviewItem[]>([]);
  const [totalItems, setTotalItems] = useState<number>(0);
  const [loadedOnPageCount, setLoadedOnPageCount] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const cursorStackRef = React.useRef<Array<string | null>>([null]);
  const lastFilterKeyRef = React.useRef<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const currentRequestIdRef = React.useRef<number>(0);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    text: string;
    type: 'success' | 'error';
    action?: { label: string; onClick: () => void };
  } | null>(null);

  // Expanded evidence drawer states
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});

  // Expanded individual person meets in split cards: key = ${itemId}_
  const [expandedSplitMeets, setExpandedSplitMeets] = useState<Record<string, boolean>>({});

  // Staged in-line assignments for unassigned meets: itemId -> { [meetId]: personIdx (or empty string) }
  const [meetAssignments, setMeetAssignments] = useState<Record<string, Record<string | number, string | number>>>({});

  // Notes Modal state (strictly non-destructive: saves evidence.admin_notes without resolving status)
  const [noteModalItem, setNoteModalItem] = useState<{ id: string; title: string } | null>(null);
  const [modalNotesText, setModalNotesText] = useState<string>('');
  const [isSavingNote, setIsSavingNote] = useState<boolean>(false);
  const [noteModalError, setNoteModalError] = useState<string | null>(null);

  const handleSaveNotes = async (reviewId: string, notesText: string) => {
    if (isSavingNote) return;
    setIsSavingNote(true);
    setNoteModalError(null);
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId, notes: notesText }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to save note (HTTP ${res.status})`);
      }

      const savedNote: string | null = data.admin_notes ?? null;
      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== reviewId) return it;
          const nextEv = { ...(it.evidence || {}) };
          if (savedNote) {
            nextEv.admin_notes = savedNote;
          } else {
            delete nextEv.admin_notes;
          }
          return { ...it, evidence: nextEv };
        })
      );
      setNoteModalItem(null);
    } catch (err: any) {
      setNoteModalError(err?.message || 'Failed to save reviewer note.');
    } finally {
      setIsSavingNote(false);
    }
  };

  // Former Name Public Profile Display Overrides: itemId -> boolean
  const [formerNameDisplayMap, setFormerNameDisplayMap] = useState<Record<string, boolean>>({});
  // Single-profile OWLCMS/IWF Name Typo Correction drafts: itemId -> { proposedCanonicalName, suppressOriginalName }
  const [singleTypoDraftMap, setSingleTypoDraftMap] = useState<
    Record<string, { proposedCanonicalName: string; suppressOriginalName: boolean }>
  >({});
  const [reviewNameEditorTarget, setReviewNameEditorTarget] = useState<{
    source: 'usaw' | 'iwf' | 'owlcms';
    entityId: string;
    currentDisplayName: string;
    defaultReason: string;
    reviewId: string;
  } | null>(null);

  // IWF Duplicate Scorecard Repair Drawer state: key = `${item.id}_${sc.db_result_id}`
  const [iwfRepairModeMap, setIwfRepairModeMap] = useState<Record<string, 'split_new' | 'reassign_existing' | null>>({});
  const [iwfNewAthleteFormMap, setIwfNewAthleteFormMap] = useState<Record<string, {
    athlete_name: string;
    gender: string;
    country_code: string;
    country_name: string;
    birth_year: string;
    iwf_lifter_id: string;
  }>>({});
  const [iwfReassignTargetMap, setIwfReassignTargetMap] = useState<Record<string, string>>({});
  const [bioSplitSelections, setBioSplitSelections] = useState<Record<string, number[]>>({});
  const [usawDupSelections, setUsawDupSelections] = useState<Record<string, number[]>>({});
  const [usawSwapMap, setUsawSwapMap] = useState<Record<string, boolean>>({});
  const [collisionAckMap, setCollisionAckMap] = useState<Record<string, boolean>>({});
  const [bioOtherSplitSelections, setBioOtherSplitSelections] = useState<Record<string, number[]>>({});
  const [bioSplitLinkMap, setBioSplitLinkMap] = useState<Record<string, boolean>>({});

  const getFormerNameDisplay = (item: AdminReviewItem): boolean => {
    if (formerNameDisplayMap[item.id] !== undefined) {
      return formerNameDisplayMap[item.id];
    }
    if (item.category === 'duplicate_profile' || item.category === 'data_hygiene_typo') {
      return false;
    }
    if (item.evidence?.display_former_name !== undefined) {
      return Boolean(item.evidence.display_former_name);
    }
    const primary = item.evidence?.primary_name || '';
    if (primary.includes('@') || /\d/.test(primary)) return false;
    return true;
  };

  const handleUpdateFormerNameDisplay = async (reviewId: string, display: boolean) => {
    setActionInProgress(reviewId);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewId,
          resolution: 'UPDATE_FORMER_NAME_DISPLAY',
          updatedEvidence: { display_former_name: display }
        })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Failed to update preference');
      setStatusNotice({ text: 'Former name display preference saved.', type: 'success' });
      setItems(prev => prev.map(item => item.id === reviewId ? {
        ...item,
        evidence: { ...item.evidence, display_former_name: display }
      } : item));
    } catch (err: any) {
      setStatusNotice({ text: err.message || 'Error updating preference', type: 'error' });
    } finally {
      setActionInProgress(null);
    }
  };

  // Counts summary across all streams
  const [counts, setCounts] = useState<{
    total: number;
    homonym_split: number;
    homonym_clean?: number;
    homonym_contested?: number;
    homonym_sport80_ready?: number;
    homonym_approved_ready?: number;
    homonym_unverified?: number;
    homonym_partial?: number;
    homonym_errors?: number;
    name_change_merge: number;
    duplicate_profile: number;
    data_hygiene_typo: number;
    cross_federation: number;
    iwf_duplicate: number;
    alias_decouple: number;
    alias_decouple_review: number;
    usaw_transitive_collision: number;
    identity_conflict: number;
    shared_membership_number: number;
    conflicting_shard_write: number;
  }>({
    total: 0,
    homonym_split: 0,
    homonym_clean: 0,
    homonym_contested: 0,
    homonym_sport80_ready: 0,
    homonym_approved_ready: 0,
    homonym_unverified: 0,
    homonym_partial: 0,
    homonym_errors: 0,
    name_change_merge: 0,
    duplicate_profile: 0,
    data_hygiene_typo: 0,
    cross_federation: 0,
    iwf_duplicate: 0,
    alias_decouple: 0,
    alias_decouple_review: 0,
    usaw_transitive_collision: 0,
    identity_conflict: 0,
    shared_membership_number: 0,
    conflicting_shard_write: 0,
  });

  // Sport80 Homonym Split Verifier & Executor state
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});
  const [sport80Filter, setSport80Filter] = useState<string>('all');
  const [verifyBatchLimit, setVerifyBatchLimit] = useState<number>(15);
  const [verifyDryRun, setVerifyDryRun] = useState<boolean>(false);
  const [isVerifyingSport80, setIsVerifyingSport80] = useState<boolean>(false);
  const [activeVerifyRun, setActiveVerifyRun] = useState<AdminScriptRunRecord | null>(null);
  const [isCancellingVerify, setIsCancellingVerify] = useState<boolean>(false);
  const [isVerifyLooping, setIsVerifyLooping] = useState<boolean>(false);
  const [verifyLoopStopRequested, setVerifyLoopStopRequested] = useState<boolean>(false);
  const [verifyLoopBatch, setVerifyLoopBatch] = useState<number>(0);
  const [verifyingSingleId, setVerifyingSingleId] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<{
    summary: any;
    logs: string;
    isDryRun?: boolean;
    executionTimeMs?: number;
    batchesCompleted?: number;
    error?: string | null;
    stopReason?: string | null;
  } | null>(null);
  const [showVerifyLogs, setShowVerifyLogs] = useState<boolean>(true);
  const [isBatchApprovingSport80, setIsBatchApprovingSport80] = useState<boolean>(false);
  const [isExecutingApproved, setIsExecutingApproved] = useState<boolean>(false);
  const [activeExecuteRun, setActiveExecuteRun] = useState<AdminScriptRunRecord | null>(null);
  const [isCancellingExecute, setIsCancellingExecute] = useState<boolean>(false);
  const [isExecuteLooping, setIsExecuteLooping] = useState<boolean>(false);
  const [executeLoopStopRequested, setExecuteLoopStopRequested] = useState<boolean>(false);
  const [executeLoopBatch, setExecuteLoopBatch] = useState<number>(0);
  const [executeSummary, setExecuteSummary] = useState<{
    processed: number;
    successful: number;
    failed: number;
    batchesCompleted: number;
    stopReason?: string | null;
  } | null>(null);
  const [executeLogs, setExecuteLogs] = useState<string | null>(null);
  const [showExecuteLogs, setShowExecuteLogs] = useState<boolean>(true);
  const verifyLoopStopRef = React.useRef<boolean>(false);
  const executeLoopStopRef = React.useRef<boolean>(false);

  // Inspect Approved Homonyms Modal state
  const [isApprovedModalOpen, setIsApprovedModalOpen] = useState<boolean>(false);
  const [approvedModalItems, setApprovedModalItems] = useState<any[]>([]);
  const [approvedModalLoading, setApprovedModalLoading] = useState<boolean>(false);
  const [approvedModalError, setApprovedModalError] = useState<string | null>(null);
  const [revertingApprovedId, setRevertingApprovedId] = useState<string | null>(null);

  const openApprovedModal = async () => {
    setIsApprovedModalOpen(true);
    setApprovedModalLoading(true);
    setApprovedModalError(null);
    try {
      const res = await fetch('/api/admin/review-queue?mode=approved_homonyms');
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load approved homonym splits');
      }
      setApprovedModalItems(Array.isArray(data.items) ? data.items : []);
    } catch (err: any) {
      setApprovedModalError(err?.message || 'Failed to load approved homonym splits');
    } finally {
      setApprovedModalLoading(false);
    }
  };

  const handleRevertApprovedFromModal = async (reviewId: string) => {
    setRevertingApprovedId(reviewId);
    setApprovedModalError(null);
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId, resolution: 'PENDING' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to revert ticket to Pending');
      }
      setApprovedModalItems((prev) => prev.filter((item) => item.id !== reviewId));
      await fetchData();
    } catch (err: any) {
      setApprovedModalError(err?.message || 'Failed to revert ticket to Pending');
    } finally {
      setRevertingApprovedId(null);
    }
  };

  const formatElapsedDuration = (ms?: number) => {
    if (!ms || ms < 0) return null;
    const totalSec = Math.round(ms / 1000);
    if (totalSec < 60) return `${totalSec}s`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}m ${secs}s`;
  };

  const handleCancelVerifyRun = async () => {
    if (!activeVerifyRun || isCancellingVerify || !isCancellableAdminScriptRunStatus(activeVerifyRun.status)) return;
    setIsCancellingVerify(true);
    if (isVerifyLooping) {
      verifyLoopStopRef.current = true;
      setVerifyLoopStopRequested(true);
    }
    try {
      const updated = await cancelAdminScriptRun(activeVerifyRun.id);
      setActiveVerifyRun(updated);
    } catch (err: any) {
      setStatusNotice({ text: err?.message || `Failed to cancel Run #${activeVerifyRun.id}`, type: 'error' });
    } finally {
      setIsCancellingVerify(false);
    }
  };

  const handleCancelExecuteRun = async () => {
    if (!activeExecuteRun || isCancellingExecute || !isCancellableAdminScriptRunStatus(activeExecuteRun.status)) return;
    setIsCancellingExecute(true);
    if (isExecuteLooping) {
      executeLoopStopRef.current = true;
      setExecuteLoopStopRequested(true);
    }
    try {
      const updated = await cancelAdminScriptRun(activeExecuteRun.id);
      setActiveExecuteRun(updated);
    } catch (err: any) {
      setStatusNotice({ text: err?.message || `Failed to cancel Run #${activeExecuteRun.id}`, type: 'error' });
    } finally {
      setIsCancellingExecute(false);
    }
  };

  const runSingleSport80Verify = async (opts: {
    queueId?: string;
    reVerify?: boolean;
    limit?: number;
    dryRun?: boolean;
    loopBatchNumber?: number;
  }) => {
    const isDryRun = opts.dryRun ?? verifyDryRun;
    const res = await fetch('/api/admin/homonym-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'verify',
        limit: opts.limit ?? verifyBatchLimit,
        dryRun: isDryRun,
        queueId: opts.queueId,
        reVerify: opts.reVerify,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success || !data.runId) {
      const enqueueErr = data.error || 'Failed to enqueue Sport80 verification';
      throw new Error(enqueueErr);
    }

    setActiveVerifyRun(data.run || null);
    const finalRun = await pollAdminScriptRun({
      endpoint: '/api/admin/homonym-verify',
      runId: Number(data.runId),
      initialRun: data.run,
      intervalMs: 2000,
      onUpdate: (run) => {
        setActiveVerifyRun(run);
      },
    });
    setActiveVerifyRun(finalRun);

    const batchLogs = finalRun.console_logs || '';
    const runSummary = finalRun.summary_json || {};
    const batchExecMs = finalRun.duration_ms ?? runSummary?.executionTimeMs ?? 0;
    const isCancelled = finalRun.status === 'CANCELLED';
    const errMsg =
      finalRun.status === 'FAILED'
        ? finalRun.error_message || `Sport80 verification run #${finalRun.id} failed`
        : null;

    if (opts.loopBatchNumber && opts.loopBatchNumber > 1) {
      const batchNum = opts.loopBatchNumber;
      setVerifyResult((prev) => {
        const prevSum = prev?.summary || {};
        const curSum = runSummary || {};
        const header = `\n=== Batch #${batchNum}${errMsg ? ' (ERROR)' : isCancelled ? ' (CANCELLED)' : ''} ===\n`;
        return {
          summary: {
            ticketsProcessed: (prevSum.ticketsProcessed ?? 0) + (curSum.ticketsProcessed ?? 0),
            verifiedNoChangesNeeded: (prevSum.verifiedNoChangesNeeded ?? 0) + (curSum.verifiedNoChangesNeeded ?? 0),
            verifiedComplete: (prevSum.verifiedComplete ?? 0) + (curSum.verifiedComplete ?? 0),
            partial: (prevSum.partial ?? 0) + (curSum.partial ?? 0),
            missingInternalIds: (prevSum.missingInternalIds ?? 0) + (curSum.missingInternalIds ?? 0),
            scrapeErrors: (prevSum.scrapeErrors ?? 0) + (curSum.scrapeErrors ?? 0),
            memberPagesScraped: (prevSum.memberPagesScraped ?? 0) + (curSum.memberPagesScraped ?? 0),
          },
          logs: `${prev?.logs || ''}${header}${batchLogs || (errMsg ? `Error: ${errMsg}` : isCancelled ? '(cancelled by admin)' : '(no output)')}`,
          isDryRun,
          executionTimeMs: (prev?.executionTimeMs ?? 0) + batchExecMs,
          batchesCompleted: errMsg || isCancelled ? (prev?.batchesCompleted ?? batchNum - 1) : batchNum,
          error: errMsg,
          stopReason: isCancelled ? 'Cancelled by admin' : (prev?.stopReason ?? null),
        };
      });
    } else {
      const prefix = opts.loopBatchNumber ? `=== Batch #1${errMsg ? ' (ERROR)' : isCancelled ? ' (CANCELLED)' : ''} ===\n` : '';
      setVerifyResult({
        summary: runSummary || {},
        logs: `${prefix}${batchLogs || (errMsg ? `Error: ${errMsg}` : isCancelled ? 'Run cancelled by admin.' : '')}`,
        isDryRun,
        executionTimeMs: batchExecMs,
        batchesCompleted: opts.loopBatchNumber ? (errMsg || isCancelled ? 0 : 1) : undefined,
        error: errMsg,
        stopReason: isCancelled ? 'Cancelled by admin' : null,
      });
    }
    setShowVerifyLogs(true);

    if (errMsg) {
      throw new Error(errMsg);
    }

    await fetchData();
    return { ...runSummary, _cancelled: isCancelled } as Record<string, any>;
  };

  const handleVerifySport80Batch = async () => {
    if (isVerifyingSport80) return;
    setIsVerifyingSport80(true);
    setActiveVerifyRun(null);
    setStatusNotice(null);
    try {
      const summary = await runSingleSport80Verify({});
      if (summary?._cancelled) {
        setStatusNotice({
          text: 'Sport80 verification run was cancelled by admin.',
          type: 'success',
        });
      } else {
        const prefix = verifyDryRun
          ? 'Dry Run complete (nothing saved)'
          : 'Sport80 check complete (tickets tagged)';
        setStatusNotice({
          text: `${prefix}: ${summary?.ticketsProcessed ?? 0} tickets checked, ${summary?.verifiedNoChangesNeeded ?? 0} already correct (0 moves needed), ${summary?.verifiedComplete ?? 0} moves ready, ${summary?.partial ?? 0} need manual review.`,
          type: 'success',
        });
      }
    } catch (err: any) {
      setStatusNotice({ text: err?.message || 'Sport80 verification failed', type: 'error' });
    } finally {
      setIsCancellingVerify(false);
      setIsVerifyingSport80(false);
    }
  };

  const handleVerifySport80Loop = async () => {
    if (isVerifyingSport80 || verifyDryRun) return;
    verifyLoopStopRef.current = false;
    setVerifyLoopStopRequested(false);
    setVerifyLoopBatch(0);
    setVerifyResult(null);
    setActiveVerifyRun(null);
    setIsVerifyingSport80(true);
    setIsVerifyLooping(true);
    setStatusNotice(null);
    let totalProcessed = 0;
    let batchNum = 0;
    let stopReason = 'All unverified tickets checked';
    try {
      while (!verifyLoopStopRef.current) {
        batchNum += 1;
        setVerifyLoopBatch(batchNum);
        const summary = await runSingleSport80Verify({ dryRun: false, loopBatchNumber: batchNum });
        const processed = summary?.ticketsProcessed ?? 0;
        totalProcessed += processed;
        if (summary?._cancelled) {
          stopReason = 'Cancelled by admin';
          break;
        }
        if (processed === 0) {
          stopReason = 'All unverified tickets checked';
          break;
        }
        if (verifyLoopStopRef.current) {
          stopReason = 'Stopped by user';
          break;
        }
      }
      setVerifyResult((prev) => (prev ? { ...prev, stopReason } : prev));
      setStatusNotice({
        text: `Sport80 auto-loop finished (${totalProcessed} ticket(s) verified across ${batchNum} batch(es) — ${stopReason}).`,
        type: 'success',
      });
    } catch (err: any) {
      const errMsg = err?.message || 'Sport80 auto-loop stopped on error';
      setVerifyResult((prev) => (prev ? { ...prev, stopReason: `Stopped on error: ${errMsg}`, error: errMsg } : prev));
      setStatusNotice({ text: errMsg, type: 'error' });
    } finally {
      setIsCancellingVerify(false);
      setIsVerifyLooping(false);
      setIsVerifyingSport80(false);
      setVerifyLoopStopRequested(false);
    }
  };

  const handleVerifySingleTicket = async (queueId: string, reVerify: boolean) => {
    if (isVerifyingSport80) return;
    setIsVerifyingSport80(true);
    setActiveVerifyRun(null);
    setVerifyingSingleId(queueId);
    setStatusNotice(null);
    try {
      const summary = await runSingleSport80Verify({ queueId, reVerify, dryRun: false });
      if (summary?._cancelled) {
        setStatusNotice({ text: `Sport80 verification for ticket #${queueId} was cancelled.`, type: 'success' });
      } else {
        setStatusNotice({ text: `Sport80 verification updated for ticket #${queueId}.`, type: 'success' });
      }
    } catch (err: any) {
      setStatusNotice({ text: err?.message || 'Single-ticket Sport80 verification failed', type: 'error' });
    } finally {
      setIsCancellingVerify(false);
      setVerifyingSingleId(null);
      setIsVerifyingSport80(false);
    }
  };

  const handleBatchApproveSport80Verified = async () => {
    const readyCount = counts.homonym_sport80_ready ?? 0;
    if (readyCount === 0 || isBatchApprovingSport80) return;
    if (!window.confirm(`Approve all ${readyCount} Sport80-verified homonym split ticket(s)?`)) return;
    setIsBatchApprovingSport80(true);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution: 'BATCH_APPROVE_SPORT80_VERIFIED' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Batch approve failed');
      }
      setStatusNotice({ text: data.message, type: 'success' });
      await fetchData();
    } catch (err: any) {
      setStatusNotice({ text: err?.message || 'Batch approve failed', type: 'error' });
    } finally {
      setIsBatchApprovingSport80(false);
    }
  };

  const parseExecuteSummary = (logsText: string) => {
    const processedMatch = logsText.match(/Processed:\s*(\d+)/i);
    const successfulMatch = logsText.match(/Successful:\s*(\d+)/i);
    const failedMatch = logsText.match(/Failed:\s*(\d+)/i);
    return {
      processed: processedMatch ? parseInt(processedMatch[1], 10) : 0,
      successful: successfulMatch ? parseInt(successfulMatch[1], 10) : 0,
      failed: failedMatch ? parseInt(failedMatch[1], 10) : 0,
    };
  };

  const handleExecuteApprovedSplits = async () => {
    const approvedCount = counts.homonym_approved_ready ?? 0;
    if (approvedCount === 0 || isExecutingApproved) return;
    if (!window.confirm(`Apply up to 50 of ${approvedCount} APPROVED homonym split ticket(s) in the database now?`)) return;
    setIsExecutingApproved(true);
    setActiveExecuteRun(null);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/admin/homonym-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'execute_approved', dryRun: false }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.runId) {
        throw new Error(data.error || 'Failed to enqueue approved splits execution');
      }
      setActiveExecuteRun(data.run || null);
      setShowExecuteLogs(true);
      setExecuteLogs(`[Run #${data.runId} queued. Waiting for worker daemon...]\n`);

      const finalRun = await pollAdminScriptRun({
        endpoint: '/api/admin/homonym-verify',
        runId: Number(data.runId),
        initialRun: data.run,
        intervalMs: 2000,
        onUpdate: (run) => {
          setActiveExecuteRun(run);
          if (run.console_logs) setExecuteLogs(run.console_logs);
        },
      });
      setActiveExecuteRun(finalRun);

      const logsText = finalRun.console_logs || '';
      const parsed = parseExecuteSummary(logsText);
      setExecuteLogs(logsText);
      setExecuteSummary({
        ...parsed,
        batchesCompleted: finalRun.status === 'CANCELLED' ? 0 : 1,
        stopReason: finalRun.status === 'CANCELLED' ? 'Cancelled by admin' : null,
      });
      setShowExecuteLogs(true);
      if (finalRun.status === 'FAILED') {
        throw new Error(finalRun.error_message || 'Failed to execute approved splits');
      }
      if (finalRun.status === 'CANCELLED') {
        setStatusNotice({
          text: finalRun.error_message || `Execute approved splits run #${finalRun.id} cancelled by admin.`,
          type: 'success',
        });
      } else {
        setStatusNotice({
          text: `Applied batch: ${parsed.successful} resolved, ${parsed.failed} failed (${parsed.processed} processed).`,
          type: 'success',
        });
      }
      await fetchData();
    } catch (err: any) {
      setStatusNotice({ text: err?.message || 'Failed to execute approved splits', type: 'error' });
    } finally {
      setIsCancellingExecute(false);
      setIsExecutingApproved(false);
    }
  };

  const handleExecuteApprovedSplitsLoop = async () => {
    const approvedCount = counts.homonym_approved_ready ?? 0;
    if (approvedCount === 0 || isExecutingApproved) return;
    if (!window.confirm(`Apply ALL ${approvedCount} APPROVED homonym split ticket(s) in batches of 50?`)) return;
    executeLoopStopRef.current = false;
    setExecuteLoopStopRequested(false);
    setExecuteLoopBatch(0);
    setExecuteLogs(null);
    setExecuteSummary(null);
    setActiveExecuteRun(null);
    setIsExecutingApproved(true);
    setIsExecuteLooping(true);
    setShowExecuteLogs(true);
    setStatusNotice(null);

    let batchNum = 0;
    let totalProcessed = 0;
    let totalSuccessful = 0;
    let totalFailed = 0;
    let stopReason = 'All approved tickets applied';

    try {
      while (!executeLoopStopRef.current) {
        batchNum += 1;
        setExecuteLoopBatch(batchNum);
        const res = await fetch('/api/admin/homonym-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'execute_approved', dryRun: false }),
        });
        const data = await res.json();
        if (!res.ok || !data.success || !data.runId) {
          throw new Error(data.error || 'Failed to enqueue approved splits execution');
        }
        setActiveExecuteRun(data.run || null);
        const finalRun = await pollAdminScriptRun({
          endpoint: '/api/admin/homonym-verify',
          runId: Number(data.runId),
          initialRun: data.run,
          intervalMs: 2000,
          onUpdate: (run) => {
            setActiveExecuteRun(run);
          },
        });
        setActiveExecuteRun(finalRun);
        const batchLogs = finalRun.console_logs || '';
        const isCancelled = finalRun.status === 'CANCELLED';
        const errMsg =
          finalRun.status === 'FAILED'
            ? finalRun.error_message || 'Failed to execute approved splits'
            : null;
        const parsed = parseExecuteSummary(batchLogs);

        totalProcessed += parsed.processed;
        totalSuccessful += parsed.successful;
        totalFailed += parsed.failed;

        const header = `${batchNum > 1 ? '\n' : ''}=== Batch #${batchNum}${errMsg ? ' (ERROR)' : isCancelled ? ' (CANCELLED)' : ''} ===\n`;
        setExecuteLogs((prev) => `${prev || ''}${header}${batchLogs || (errMsg ? `Error: ${errMsg}` : isCancelled ? '(cancelled by admin)' : '(no output)')}`);
        setExecuteSummary({
          processed: totalProcessed,
          successful: totalSuccessful,
          failed: totalFailed,
          batchesCompleted: errMsg || isCancelled ? batchNum - 1 : batchNum,
          stopReason: isCancelled ? 'Cancelled by admin' : null,
        });

        if (errMsg) {
          throw new Error(errMsg);
        }

        await fetchData();

        if (isCancelled) {
          stopReason = 'Cancelled by admin';
          break;
        }

        if (parsed.processed === 0) {
          stopReason = 'All approved tickets applied';
          break;
        }
        if (parsed.successful === 0) {
          stopReason = `Stopped: ${parsed.failed} ticket(s) could not be applied (see log)`;
          break;
        }
        if (executeLoopStopRef.current) {
          stopReason = 'Stopped by user';
          break;
        }
        if (parsed.processed < 50) {
          stopReason = 'All approved tickets applied';
          break;
        }
      }

      setExecuteSummary((prev) => (prev ? { ...prev, stopReason } : prev));
      setStatusNotice({
        text: `Apply All finished: ${totalSuccessful} resolved, ${totalFailed} failed across ${batchNum} batch(es) (${stopReason}).`,
        type: totalFailed > 0 ? 'error' : 'success',
      });
    } catch (err: any) {
      const errMsg = err?.message || 'Apply All stopped on error';
      setExecuteSummary((prev) => (prev ? { ...prev, stopReason: `Stopped on error: ${errMsg}` } : prev));
      setStatusNotice({ text: errMsg, type: 'error' });
    } finally {
      setIsExecuteLooping(false);
      setIsExecutingApproved(false);
      setExecuteLoopStopRequested(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const fetchData = async (overrides?: {
    category?: ReviewCategory;
    status?: ReviewStatus;
    page?: number;
    search?: string;
    preserveNotice?: boolean;
    cursor?: string | null;
  }) => {
    const effCategory = overrides?.category ?? activeCategory;
    const effStatus = overrides?.status ?? selectedStatus;
    const effPage = overrides?.page ?? page;
    const effSearch = overrides?.search !== undefined ? overrides.search : searchQuery;

    const filterKey = `${effCategory}|${effStatus}|${homonymSubsegment}|${sport80Filter}|${effSearch.trim()}`;
    if (lastFilterKeyRef.current !== filterKey) {
      lastFilterKeyRef.current = filterKey;
      cursorStackRef.current = [null];
    }
    const activeCursor =
      effPage <= 1
        ? null
        : overrides?.cursor !== undefined
          ? overrides.cursor
          : (cursorStackRef.current[effPage - 1] ?? null);

    const requestId = ++currentRequestIdRef.current;
    setLoading(true);
    if (!overrides?.preserveNotice) {
      setStatusNotice(null);
    }
    try {
      const params = new URLSearchParams({
        category: effCategory,
        status: effStatus,
        page: effPage.toString(),
        limit: limit.toString()
      });
      if (effCategory === 'homonym_split' && homonymSubsegment !== 'all') {
        params.set('subsegment', homonymSubsegment);
      }
      if (effCategory === 'homonym_split' && sport80Filter !== 'all') {
        params.set('sport80Status', sport80Filter);
      }
      if (effSearch.trim()) {
        params.set('search', effSearch.trim());
      }
      if (activeCursor) {
        params.set('cursor', activeCursor);
      }

      const res = await fetch(`/api/admin/review-queue?${params.toString()}`);
      const data = await res.json();
      if (currentRequestIdRef.current !== requestId) return;
      if (data.success) {
        const nextItems = data.items || [];
        setItems(nextItems);
        setLoadedOnPageCount(nextItems.length);
        setTotalItems(data.total || 0);
        setHasMore(Boolean(data.hasMore));
        setNextCursor(typeof data.nextCursor === 'string' ? data.nextCursor : null);
        if (data.counts) {
          setCounts(data.counts);
        }
      } else {
        setStatusNotice({ text: data.error || 'Failed to fetch review queue', type: 'error' });
      }
    } catch (err: any) {
      if (currentRequestIdRef.current !== requestId) return;
      setStatusNotice({ text: err.message || 'Network error fetching reviews', type: 'error' });
    } finally {
      if (currentRequestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  };

  const lastNavNonceRef = React.useRef<number>(0);

  useEffect(() => {
    if (!navigationTarget || navigationTarget.nonce === lastNavNonceRef.current) return;
    lastNavNonceRef.current = navigationTarget.nonce;
    const nextCategory = navigationTarget.category || 'all';
    const nextStatus = navigationTarget.status || 'PENDING';
    const nextSearch = navigationTarget.search ?? '';
    setActiveCategory(nextCategory);
    setSelectedStatus(nextStatus);
    setSearchQuery(nextSearch);
    setPage(1);
    fetchData({
      category: nextCategory,
      status: nextStatus,
      page: 1,
      search: nextSearch,
    });
  }, [navigationTarget]);

  useEffect(() => {
    fetchData();
  }, [activeCategory, selectedStatus, page, homonymSubsegment, sport80Filter]);

  // Synchronize total review count to parent component post-commit without render-phase collisions
  useEffect(() => {
    if (onCountChange) {
      onCountChange(counts.total);
    }
  }, [counts.total, onCountChange]);

  // Handle Search submit / Enter
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchData();
  };

  const toggleSplitMeets = (key: string) => {
    setExpandedSplitMeets((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAssignMeet = (itemId: string, meetId: string | number, assignedValue: string) => {
    setMeetAssignments((prev) => ({
      ...prev,
      [itemId]: {
        ...(prev[itemId] || {}),
        [meetId]: assignedValue === 'external' ? 'external' : (assignedValue === '' ? '' : Number(assignedValue))
      }
    }));
  };

  const buildUpdatedEvidenceForSplit = (item: AdminReviewItem) => {
    const itemOverrides = meetAssignments[item.id] || {};
    const ev = item.evidence || {};
    const splitPlan = ev.split_plan || {};
    const unMeets = splitPlan.unidentifiedCompetitions || [];
    const splits = splitPlan.splits || splitPlan.athletes || [];

    const updatedUnMeets = unMeets.map((un: any) => {
      const mid = un.meet_id || un.id;
      const isCandidateHolder = typeof un.current_person_index === 'number';
      const defaultVal = isCandidateHolder ? un.current_person_index : (un.external_holder ? 'external' : '');
      const chosenVal = itemOverrides[mid] !== undefined ? itemOverrides[mid] : (un.assigned_to ?? defaultVal);

      if (chosenVal === 'external') {
        const extLifterId = un.external_holder?.lifter_id ?? null;
        const fromLifterId = un.current_lifter_id ?? un.from_lifter_id ?? un.lifter_id ?? extLifterId;
        return {
          ...un,
          assigned_to: 'external',
          assigned_person: null,
          assigned_membership: un.external_holder?.membership_number || null,
          assigned_lifter_id: extLifterId,
          donor_person: 'external',
          donor_lifter_id: fromLifterId,
          from_lifter_id: fromLifterId,
          target_lifter_id: extLifterId,
          ...(un.result_id ? { result_id: un.result_id } : {})
        };
      }
      const targetIdx = Number(chosenVal);
      const targetPerson = splits[targetIdx];
      const targetLifterId = targetPerson?.lifter_id ?? null;
      const fromLifterId = un.current_lifter_id ?? un.from_lifter_id ?? un.lifter_id ?? un.external_holder?.lifter_id ?? null;

      return {
        ...un,
        assigned_to: targetIdx,
        assigned_person: targetIdx + 1,
        assigned_membership: targetPerson
          ? (targetPerson.membershipNumber || targetPerson.membership_number || null)
          : null,
        assigned_lifter_id: targetLifterId,
        donor_person: isCandidateHolder ? un.current_person_index + 1 : (un.external_holder ? 'external' : null),
        donor_lifter_id: fromLifterId,
        from_lifter_id: fromLifterId,
        target_lifter_id: targetLifterId,
        ...(un.result_id ? { result_id: un.result_id } : {})
      };
    });

    return {
      ...ev,
      split_plan: {
        ...splitPlan,
        unidentifiedCompetitions: updatedUnMeets
      }
    };
  };

  const handleSavePlan = async (item: AdminReviewItem) => {
    const updatedEv = buildUpdatedEvidenceForSplit(item);
    setActionInProgress(item.id);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId: item.id, resolution: 'UPDATE_PLAN', updatedEvidence: updatedEv })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Failed to save plan');

      setStatusNotice({
        text: 'Meet assignments saved to split plan successfully.',
        type: 'success'
      });

      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, evidence: updatedEv } : i))
      );
    } catch (err: any) {
      const msg = err?.message || 'Failed to save plan';
      setCardErrors((prev) => ({ ...prev, [item.id]: msg }));
      setStatusNotice({ text: msg, type: 'error' });
    } finally {
      setActionInProgress(null);
    }
  };

  // Audit Modal Data Fetcher
  const openCleanAuditModal = async () => {
    setIsAuditModalOpen(true);
    setAuditLoading(true);
    try {
      const res = await fetch('/api/admin/review-queue?mode=clean_audit');
      const data = await res.json();
      if (data.success && Array.isArray(data.items)) {
        setAuditItems(data.items);
        setSelectedAuditIds(new Set(data.items.map((i: any) => i.id)));
      } else {
        throw new Error(data.error || 'Failed to load clean partition items');
      }
    } catch (err: any) {
      setStatusNotice({ text: err.message, type: 'error' });
    } finally {
      setAuditLoading(false);
    }
  };

  // Batch Approval for Clean Partitions
  const handleBatchApprove = async () => {
    const idsToApprove = Array.from(selectedAuditIds);
    if (idsToApprove.length === 0) return;
    setAuditActing(true);
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewIds: idsToApprove, resolution: 'APPROVED' })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Batch approval failed');

      setRecentBatch({
        id: Date.now().toString(),
        count: idsToApprove.length,
        date: new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' }),
        ids: idsToApprove
      });

      setStatusNotice({
        text: `Clean partitions reconciled: ${idsToApprove.length} items marked as APPROVED.`,
        type: 'success'
      });

      setIsAuditModalOpen(false);
      fetchData();
    } catch (err: any) {
      setStatusNotice({ text: err.message, type: 'error' });
    } finally {
      setAuditActing(false);
    }
  };

  // Batch Undo for Reverting Approved Batch
  const handleUndoBatch = async () => {
    if (!recentBatch || recentBatch.ids.length === 0) return;
    setActionInProgress('batch_undo');
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewIds: recentBatch.ids, resolution: 'PENDING' })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Failed to undo batch');

      setStatusNotice({
        text: `Batch undone: ${recentBatch.ids.length} items restored back to PENDING.`,
        type: 'success'
      });

      setRecentBatch(null);
      fetchData();
    } catch (err: any) {
      setStatusNotice({ text: err.message, type: 'error' });
    } finally {
      setActionInProgress(null);
    }
  };

  // Resolve Review Item (or Revert to Pending)
  const handleResolve = async (
    reviewId: string,
    resolution: 'APPROVED' | 'REJECTED' | 'PENDING',
    notes?: string,
    updatedEvidence?: Record<string, any>
  ) => {
    setActionInProgress(reviewId);
    setStatusNotice(null);
    setCardErrors((prev) => {
      if (!prev[reviewId]) return prev;
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });

    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId, resolution, notes, updatedEvidence })
      });

      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Resolution failed');

      const isRevert = resolution === 'PENDING';
      setStatusNotice({
        text: data.message || (isRevert ? 'Review item reverted to pending.' : `Review item marked as ${resolution.toLowerCase()}.`),
        type: 'success'
      });

      // Update state
      if (selectedStatus === 'PENDING') {
        if (!isRevert) {
          setItems((prev) => prev.filter((item) => item.id !== reviewId));
          setTotalItems((prev) => Math.max(0, prev - 1));
        }
      } else if (isRevert) {
        setItems((prev) => prev.filter((item) => item.id !== reviewId));
        setTotalItems((prev) => Math.max(0, prev - 1));
      } else {
        setItems((prev) =>
          prev.map((item) =>
            item.id === reviewId
              ? {
                ...item,
                status: resolution,
                resolved_at: new Date().toISOString(),
                evidence: { ...(updatedEvidence || item.evidence), ...(notes ? { admin_notes: notes } : {}) }
              }
              : item
          )
        );
      }

      // Update counts
      setCounts((prev) => {
        const itemCat = items.find((i) => i.id === reviewId)?.category;
        const delta = isRevert ? 1 : -1;
        return {
          ...prev,
          total: Math.max(0, prev.total + delta),
          ...(itemCat ? { [itemCat]: Math.max(0, (prev[itemCat] || 0) + delta) } : {})
        };
      });
    } catch (err: any) {
      const msg = err?.message || 'Resolution failed';
      setCardErrors((prev) => ({ ...prev, [reviewId]: msg }));
      setStatusNotice({ text: msg, type: 'error' });
    } finally {
      setActionInProgress(null);
      setNoteModalItem(null);
      setModalNotesText('');
    }
  };

  // Real-time Database Status Check for IWF Duplicate Card
  const handleCheckIwfStatus = async (item: AdminReviewItem) => {
    setActionInProgress(item.id);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/admin/review-queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewId: item.id, resolution: 'CHECK_IWF_STATUS' })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Failed to check database status');
      setStatusNotice({ text: data.message, type: data.verified ? 'success' : 'error' });
      if (Array.isArray(data.scorecards)) {
        setItems((prev) => prev.map((i) => i.id === item.id ? {
          ...i,
          evidence: {
            ...i.evidence,
            duplicate_scorecards: data.scorecards,
            last_status_check: {
              checked_at: new Date().toISOString(),
              scorecards_found: data.scorecardsFound,
              registered_categories: data.requiredCategories,
              is_complete: data.verified
            }
          }
        } : i));
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to check IWF status';
      setCardErrors((prev) => ({ ...prev, [item.id]: msg }));
      setStatusNotice({ text: msg, type: 'error' });
    } finally {
      setActionInProgress(null);
    }
  };

  // Mark as Verified & Resolved (0 DB Modifications)
  const handleConfirmVerified = async (item: AdminReviewItem) => {
    await handleResolve(
      item.id,
      'APPROVED',
      'Database verified correct: all registered competition categories present in live records with 0 mutations.',
      { repair_action: 'CONFIRMED_OFFICIAL', verified_complete_in_db: true }
    );
  };

  // Trigger Targeted Local Puppeteer Re-Scrape for IWF Event
  const handleRescrapeIwfEvent = async (item: AdminReviewItem, year: string, eventId: string, athleteName: string) => {
    setActionInProgress(item.id);
    setStatusNotice(null);
    try {
      const res = await fetch('/api/admin/iwf-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year: year ? Number(year) : undefined,
          event_id: eventId,
          athlete_name: athleteName,
          force: true,
          dryRun: false
        })
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Failed to execute targeted re-scrape');
      setStatusNotice({ text: `Targeted re-scrape complete for ${athleteName} (Event #${eventId}). Re-checking database...`, type: 'success' });
      await handleCheckIwfStatus(item);
      fetchData();
    } catch (err: any) {
      const msg = err?.message || 'Failed to execute targeted re-scrape';
      setCardErrors((prev) => ({ ...prev, [item.id]: msg }));
      setStatusNotice({ text: msg, type: 'error' });
    } finally {
      setActionInProgress(null);
    }
  };

  const totalPages = Math.ceil(totalItems / limit) || 1;

  // Confidence Score badge styling helper
  const getConfidenceBadge = (score: number | null) => {
    if (score === null || score === undefined) return null;
    let colorClasses = 'bg-rose-500/20 text-rose-800 dark:text-rose-300 border-rose-500/30';
    if (score >= 90) {
      colorClasses = 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-500/30';
    } else if (score >= 70) {
      colorClasses = 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/30';
    }
    return (
      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${colorClasses}`}>
        Confidence: {score}%
      </span>
    );
  };

  // Category accent border helper for outer card definition
  const getCategoryAccentBorder = (category: string) => {
    switch (category) {
      case 'iwf_duplicate':
        return 'border-l-2 border-l-amber-500';
      case 'homonym_split':
        return 'border-l-2 border-l-indigo-500';
      case 'name_change_merge':
        return 'border-l-2 border-l-emerald-500';
      case 'duplicate_profile':
        return 'border-l-2 border-l-sky-500';
      case 'data_hygiene_typo':
        return 'border-l-2 border-l-rose-500';
      case 'cross_federation':
        return 'border-l-2 border-l-purple-500';
      case 'alias_decouple_review':
      case 'usaw_transitive_collision':
        return 'border-l-2 border-l-fuchsia-500';
      case 'shared_membership_number':
      case 'conflicting_shard_write':
        return 'border-l-2 border-l-rose-500';
      default:
        return 'border-l-2 border-l-[color:var(--border-primary)]';
    }
  };

  // Extensible, source-aware provenance telemetry resolver
  const getProvenanceTelemetry = (item: AdminReviewItem) => {
    const ev = item.evidence || {};
    // 1. User / Community Flag or Issue Ticket
    if (ev.issue_ticket_number) {
      return {
        label: `Staged from Ticket ${ev.issue_ticket_number} • ${formatEasternDateTime(item.created_at)}`,
        title: `Pushed into the review dashboard from User Issue Ticket ${ev.issue_ticket_number}.`
      };
    }
    if (ev.source_type === 'conflict_alert') {
      return {
        label: `Promoted from Conflict Alert • ${formatEasternDateTime(item.created_at)}`,
        title: 'Promoted into this review stream from a Membership & Shard Conflict Alert.'
      };
    }
    if (ev.flagged_by || ev.source_type === 'user' || ev.source_type === 'user_report' || (item as any).source === 'user') {
      const reporter = ev.reporter_name || ev.flagged_by || 'Registered User';
      return {
        label: `Reported by ${reporter} • ${formatEasternDateTime(item.created_at)}`,
        title: 'Flagged by a registered user dispute/report on the platform.'
      };
    }
    // 2. Automated Pipelines & Baseline Seeders
    if (item.category === 'iwf_duplicate' || ev.source_type === 'seeder') {
      const pairText = ev.pair_id ? ` • Pair #${ev.pair_id}` : '';
      return {
        label: `Historical Catalog Seeder (DUPLICATE_DATA_CORRECTION.json${pairText}) • Staged: ${formatEasternDateTime(item.created_at)}`,
        title: 'Cataloged from the 14 historical multi-category same-meet collision pairs identified during the October 31, 2025 database audit.'
      };
    }
    if (item.category === 'cross_federation') {
      return {
        label: `Daily Cross-Federation Discovery Pipeline (5:00 PM EST) • Staged: ${formatEasternDateTime(item.created_at)}`,
        title: 'Flagged in the 60–79% match confidence band by link-new-iwf-athletes.js.'
      };
    }
    if (item.category === 'alias_decouple_review') {
      return {
        label: `Issue Reporting Ticket • Staged: ${formatEasternDateTime(item.created_at)}`,
        title: 'Staged from a combined-profile report after the backend validates the reported USAW profile and snapshots its alias edges.'
      };
    }
    if (item.category === 'usaw_transitive_collision') {
      return {
        label: `USAW Transitive Collision Guard • Staged: ${formatEasternDateTime(item.created_at)}`,
        title: 'Staged when a proposed cross-federation alias would connect two distinct USAW profiles through one bridge athlete.'
      };
    }
    if (['name_change_merge', 'duplicate_profile', 'data_hygiene_typo'].includes(item.category)) {
      return {
        label: `USAW Daily Discovery Pipeline • Staged: ${formatEasternDateTime(item.created_at)}`,
        title: 'Evaluated by scan-usaw-name-changes.js across accounts sharing identical USAW membership numbers.'
      };
    }
    if (item.category === 'homonym_split') {
      return {
        label: `Daily Homonym Scanner (4:00 AM EST) • Staged: ${formatEasternDateTime(item.created_at)}`,
        title: 'Flagged by contamination-cleanup-master.js where a single lifter_id is attached to multiple membership numbers.'
      };
    }
    // 3. Extensible Default / Fallback
    return {
      label: `Staged for Review: ${formatEasternDateTime(item.created_at)}`,
      title: 'Timestamp when this item was detected and staged in the administrative review queue.'
    };
  };

  return (
    <div className="w-full space-y-5">
      {/* Unified Administrative Dashboard Header Card */}
      <div className="card-primary space-y-4 p-4 sm:p-5">
        {/* Top Header Row */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-800 dark:text-indigo-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-app-primary flex items-center gap-2">
                Multi-Stream Data Quality &amp; Identity Review Dashboard
                {counts.total > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 border border-indigo-500/30">
                    {counts.total.toLocaleString()} Staged
                  </span>
                )}
              </h3>
              <p className="text-xs text-app-secondary">
                Persistent identity queue: shared-name separation, profile corrections, cross-federation links, and alias-decoupling reviews.
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              fetchData();
            }}
            disabled={loading}
            className="p-2 text-app-secondary hover:text-app-primary rounded-lg hover:bg-app-surface transition disabled:opacity-50"
            title="Refresh Review Queue"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* 1b. Proactive Membership & Shard Conflict Alert Bar */}
        <button
          type="button"
          onClick={() => {
            setActiveCategory(IDENTITY_CONFLICT_FILTER);
            setPage(1);
          }}
          className={`w-full p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-3 flex-wrap ${
            activeCategory === IDENTITY_CONFLICT_FILTER
              ? 'bg-rose-500/15 border-rose-500 ring-1 ring-rose-500/30 text-app-primary shadow-md'
              : counts.identity_conflict > 0
                ? 'bg-rose-500/10 hover:bg-rose-500/15 border-rose-500/40 text-app-primary'
                : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.05] border-app-primary text-app-secondary'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`p-1.5 rounded-lg shrink-0 ${
                counts.identity_conflict > 0
                  ? 'bg-rose-500/20 text-rose-800 dark:text-rose-400'
                  : 'bg-app-primary dark:bg-white/[0.04] text-app-tertiary dark:text-app-muted'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-app-primary flex items-center gap-2 flex-wrap">
                <span>Membership &amp; Shard Conflict Alerts</span>
                {counts.identity_conflict > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-800 dark:text-rose-300 border border-rose-500/40">
                    {counts.identity_conflict.toLocaleString()} Pending
                  </span>
                )}
              </div>
              <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-0.5">
                {counts.identity_conflict > 0
                  ? `${counts.shared_membership_number.toLocaleString()} shared membership number alert(s) • ${counts.conflicting_shard_write.toLocaleString()} conflicting shard write alert(s)`
                  : 'No active shared-membership or conflicting-shard alerts detected'}
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-rose-800 dark:text-rose-400 shrink-0">
            {activeCategory === IDENTITY_CONFLICT_FILTER ? 'Viewing Alerts' : 'Inspect Alerts →'}
          </span>
        </button>

        {/* 2. Stream Metric Badges & Category Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {/* All Categories */}
          <button
            onClick={() => {
              setActiveCategory('all');
              setPage(1);
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === 'all'
              ? 'bg-app-secondary border-indigo-500 shadow-md ring-1 ring-indigo-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug">All Review Categories</span>
              <span className="p-1 rounded-md bg-indigo-500/10 text-indigo-800 dark:text-indigo-400 shrink-0">
                <Layers className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-app-primary">
                {counts.total.toLocaleString()}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">Complete athlete identity review queue</div>
            </div>
          </button>

          {/* Alias separation reports and transitive collision guards */}
          <button
            onClick={() => {
              setActiveCategory(ALIAS_REVIEW_FILTER);
              setPage(1);
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === ALIAS_REVIEW_FILTER
              ? 'bg-app-secondary border-fuchsia-500 shadow-md ring-1 ring-fuchsia-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug">
                Alias Separation Reviews
              </span>
              <span className="p-1 rounded-md bg-fuchsia-500/10 text-fuchsia-800 dark:text-fuchsia-400 shrink-0">
                <GitFork className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-fuchsia-800 dark:text-fuchsia-300">
                {counts.alias_decouple.toLocaleString()}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">
                Decouple one incorrect profile link while preserving distinct athletes
              </div>
            </div>
          </button>

          {/* Stream 1: USAW Athletes Sharing a Name */}
          <button
            onClick={() => {
              setActiveCategory('homonym_split');
              setPage(1);
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === 'homonym_split'
              ? 'bg-app-secondary border-indigo-500 shadow-md ring-1 ring-indigo-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug">USAW Athletes Sharing a Name</span>
              <span className="p-1 rounded-md bg-indigo-500/10 text-indigo-800 dark:text-indigo-400 shrink-0">
                <GitFork className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-indigo-800 dark:text-indigo-300">
                {counts.homonym_split.toLocaleString()}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">Separate distinct lifters with identical names into individual profiles</div>
            </div>
          </button>

          {/* Stream 2: USAW Athlete Name Changes */}
          <button
            onClick={() => {
              setActiveCategory('name_change_merge');
              setPage(1);
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === 'name_change_merge'
              ? 'bg-app-secondary border-emerald-500 shadow-md ring-1 ring-emerald-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug">USAW Athlete Name Changes</span>
              <span className="p-1 rounded-md bg-emerald-500/10 text-emerald-800 dark:text-emerald-400 shrink-0">
                <UserCheck className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-emerald-800 dark:text-emerald-300">
                {counts.name_change_merge.toLocaleString()}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">Link past competition history to an athlete's updated official name</div>
            </div>
          </button>

          {/* Stream 3: USAW Fractured Athlete Profiles */}
          <button
            onClick={() => {
              setActiveCategory('duplicate_profile');
              setPage(1);
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === 'duplicate_profile'
              ? 'bg-app-secondary border-sky-500 shadow-md ring-1 ring-sky-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug">USAW Fractured Athlete Profiles</span>
              <span className="p-1 rounded-md bg-sky-500/10 text-sky-800 dark:text-sky-400 shrink-0">
                <Copy className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-sky-800 dark:text-sky-300">
                {counts.duplicate_profile.toLocaleString()}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">Consolidate multiple database records for the same lifter so all competition history displays on one page</div>
            </div>
          </button>

          {/* Stream 4: USAW Name Typo Corrections */}
          <button
            onClick={() => {
              setActiveCategory('data_hygiene_typo');
              setPage(1);
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === 'data_hygiene_typo'
              ? 'bg-app-secondary border-rose-500 shadow-md ring-1 ring-rose-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug">Name Typo Corrections</span>
              <span className="p-1 rounded-md bg-rose-500/10 text-rose-800 dark:text-rose-400 shrink-0">
                <Sparkles className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-rose-800 dark:text-rose-300">
                {counts.data_hygiene_typo.toLocaleString()}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">Fix misspelled names and email address artifacts</div>
            </div>
          </button>

          {/* Stream 5: Cross-Federation Athlete Linking */}
          <button
            onClick={() => {
              setActiveCategory('cross_federation');
              setPage(1);
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === 'cross_federation'
              ? 'bg-app-secondary border-indigo-500 shadow-md ring-1 ring-indigo-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug inline-flex items-center gap-1">
                <span>Cross-Federation Athlete Linking</span>
                <span
                  className="inline-flex cursor-help"
                  title="Populated automatically during IWF meet imports (link-new-iwf-athletes.js) when an athlete is a close but uncertain match to a USAW or OWLCMS profile, plus any 60% to 79% matches surfaced by Run Matching Batch."
                >
                  <Info className="w-3 h-3 text-indigo-800 dark:text-indigo-400 shrink-0" />
                </span>
              </span>
              <span className="p-1 rounded-md bg-indigo-500/10 text-indigo-800 dark:text-indigo-400 shrink-0">
                <Globe className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-indigo-800 dark:text-indigo-300">
                {counts.cross_federation}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">Unify an athlete's profiles across federations and meet management platforms</div>
            </div>
          </button>

          {/* Stream 6: IWF Multi-Result Athlete Reviews */}
          <button
            onClick={() => {
              if (activeCategory === 'iwf_duplicate') {
                fetchData();
              } else {
                setActiveCategory('iwf_duplicate');
                setPage(1);
              }
            }}
            className={`p-3 rounded-xl border text-left transition-all flex flex-col justify-between h-full ${activeCategory === 'iwf_duplicate'
              ? 'bg-app-secondary border-amber-500 shadow-md ring-1 ring-amber-500/20 text-app-primary'
              : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border-app-primary text-app-secondary'
              }`}
            title="Competitions where multiple distinct meet results share identical or closely matching athlete names. Requires administrator review to determine whether these results represent one athlete competing multiple times or distinct individuals sharing a name."
          >
            <div className="flex items-start justify-between gap-1.5 min-h-[2.5rem]">
              <span className="text-xs font-semibold text-app-primary leading-snug">IWF Multi-Result Athlete Reviews</span>
              <span className="p-1 rounded-md bg-amber-500/10 text-amber-800 dark:text-amber-400 shrink-0">
                <Scale className="w-3.5 h-3.5" />
              </span>
            </div>
            <div className="mt-2">
              <div className="text-xl font-bold text-amber-800 dark:text-amber-300">
                {counts.iwf_duplicate}
              </div>
              <div className="text-[10px] text-app-tertiary dark:text-app-muted mt-0.5 leading-snug">Verify lifters with multiple entries or matching names in a single meet</div>
            </div>
          </button>
        </div>

        {/* Bottom Row: Search & Status Filters Integrated Within Header Card */}
        <div className="pt-3 border-t border-app-primary flex flex-col sm:flex-row items-center justify-between gap-3">
          {/* Search Input */}
          <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-app-tertiary dark:text-app-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search athlete, member #, or meet..."
              className="w-full pl-9 pr-8 py-1.5 bg-app-primary dark:bg-white/[0.02] border border-app-primary rounded-lg text-xs text-app-primary placeholder:text-app-tertiary dark:placeholder:text-app-muted focus:outline-none focus:border-[color:var(--border-focus)] focus:bg-app-secondary dark:focus:bg-white/[0.05]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-app-tertiary dark:text-app-muted hover:text-app-primary"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          {/* Status Filter Tabs */}
          <div className="flex items-center gap-1 bg-app-primary dark:bg-white/[0.02] p-1 rounded-lg border border-app-primary self-stretch sm:self-auto justify-center">
            {(['PENDING', 'APPROVED', 'RESOLVED', 'REJECTED', 'ALL'] as ReviewStatus[]).map((st) => (
              <button
                key={st}
                onClick={() => {
                  setSelectedStatus(st);
                  setPage(1);
                }}
                className={`px-3 py-1 rounded-md text-[11px] font-semibold transition ${selectedStatus === st
                  ? 'bg-app-secondary text-app-primary shadow-sm border border-app-primary'
                  : 'text-app-secondary hover:text-app-primary hover:bg-app-surface'
                  }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Homonym Subsegment Filter & Clean Reconciliation Banner */}
      {activeCategory === 'homonym_split' && (
        <div className="p-3 card-primary flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted mr-1">View:</span>
            <button
              onClick={() => {
                setHomonymSubsegment('all');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition ${homonymSubsegment === 'all'
                ? 'bg-indigo-700 dark:bg-indigo-600 text-white shadow'
                : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary text-app-secondary'
                }`}
            >
              All Homonym Groups ({counts.homonym_split?.toLocaleString() ?? 0})
            </button>
            <button
              onClick={() => {
                setHomonymSubsegment('contested');
                setPage(1);
              }}
              className={`group relative px-2.5 py-1 rounded-md text-[11px] font-semibold transition flex items-center gap-1.5 ${homonymSubsegment === 'contested'
                ? 'bg-amber-700 dark:bg-amber-600 text-white shadow'
                : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary text-app-secondary'
                }`}
            >
              <span>Splits with Flagged Competitions ({counts.homonym_contested?.toLocaleString() ?? 0})</span>
              <AlertTriangle className="w-3 h-3 text-amber-800 dark:text-amber-300 opacity-80 group-hover:opacity-100 flex-shrink-0" />
              <span className="pointer-events-none absolute left-0 top-full mt-1.5 w-64 rounded-lg bg-app-secondary border border-app-primary text-app-primary p-2 text-[10px] shadow-xl opacity-0 group-hover:opacity-100 transition-opacity z-50 normal-case font-normal text-left">
                Shared-name athlete groups containing one or more competitions that could not be linked to a membership number and require attribution review.
              </span>
            </button>
            <button
              onClick={() => {
                setHomonymSubsegment('clean');
                setPage(1);
              }}
              className={`group relative px-2.5 py-1 rounded-md text-[11px] font-semibold transition flex items-center gap-1.5 ${homonymSubsegment === 'clean'
                ? 'bg-emerald-700 dark:bg-emerald-600 text-white shadow'
                : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary text-app-secondary'
                }`}
            >
              <span>Zero-Conflict Identity Splits ({counts.homonym_clean?.toLocaleString() ?? 0})</span>
              <Info className="w-3 h-3 text-emerald-800 dark:text-emerald-300 opacity-80 group-hover:opacity-100 flex-shrink-0" />
              <span className="pointer-events-none absolute right-0 top-full mt-1.5 w-72 rounded-lg bg-app-secondary border border-app-primary text-app-primary p-2 text-[10px] shadow-xl opacity-0 group-hover:opacity-100 transition-opacity z-50 normal-case font-normal text-left">
                Shared-name athlete groups where 100% of historical competitions are already linked to verified USA Weightlifting membership numbers. Approving establishes separate profiles without moving any scorecards.
              </span>
            </button>
          </div>

          {selectedStatus === 'PENDING' && (
            <button
              onClick={openCleanAuditModal}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border border-emerald-500/30 transition flex items-center gap-1.5 shadow-sm"
              title="Review and batch-resolve homonym groups where all historical competitions are already linked to verified candidate profiles"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400" />
              <span>Audit & Batch-Resolve Zero-Conflict Splits</span>
            </button>
          )}
        </div>
      )}

      {/* Sport80 Automated Homonym Verification & Execution Panel */}
      {activeCategory === 'homonym_split' && (
        <div className="p-4 card-primary space-y-3.5 shadow-sm border-l-2 border-l-sky-500">
          {/* Header & Plain-English Explainer */}
          <div className="space-y-2.5">
            <div>
              <h4 className="text-xs font-bold text-app-primary uppercase tracking-wider flex items-center gap-2">
                <span className="text-sky-800 dark:text-sky-400">Automated Sport80 Verification</span>
                <span className="text-[10px] font-normal normal-case text-app-tertiary dark:text-app-muted">(3-Step Workflow)</span>
              </h4>
              <p className="text-[11px] text-app-secondary mt-0.5">
                Automatically checks each shared-name athlete&apos;s Sport80 member page to see which person competed at each meet, so you don&apos;t have to open every page manually.
              </p>
            </div>

            {/* Prominent Sport80 Status Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] font-semibold text-app-tertiary dark:text-app-muted mr-1">Sport80 Status:</span>
              <button
                type="button"
                onClick={() => {
                  setSport80Filter('all');
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                  sport80Filter === 'all'
                    ? 'bg-sky-700 dark:bg-sky-600 text-white shadow'
                    : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary text-app-secondary'
                }`}
              >
                All ({counts.homonym_split?.toLocaleString() ?? 0})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSport80Filter('unverified');
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                  sport80Filter === 'unverified'
                    ? 'bg-slate-600 text-white shadow'
                    : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary text-app-secondary'
                }`}
              >
                Unverified ({counts.homonym_unverified?.toLocaleString() ?? 0})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSport80Filter('batch_approvable');
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                  sport80Filter === 'batch_approvable'
                    ? 'bg-emerald-700 dark:bg-emerald-600 text-white shadow'
                    : (counts.homonym_sport80_ready ?? 0) > 0
                      ? 'bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
                      : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary text-app-secondary'
                }`}
              >
                Ready to Approve ({counts.homonym_sport80_ready?.toLocaleString() ?? 0})
              </button>
              <button
                type="button"
                onClick={() => {
                  setSport80Filter('PARTIAL');
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition flex items-center gap-1.5 cursor-pointer ${
                  sport80Filter === 'PARTIAL'
                    ? 'bg-amber-700 dark:bg-amber-600 text-white shadow'
                    : (counts.homonym_partial ?? 0) > 0
                      ? 'bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/50 text-amber-800 dark:text-amber-300'
                      : 'bg-app-primary dark:bg-white/[0.02] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary text-app-secondary'
                }`}
              >
                {(counts.homonym_partial ?? 0) > 0 && <AlertTriangle className="w-3 h-3 shrink-0" />}
                <span>Partial: Needs Manual Review ({counts.homonym_partial?.toLocaleString() ?? 0})</span>
              </button>
              {((counts.homonym_errors ?? 0) > 0 || sport80Filter === 'errors') && (
                <button
                  type="button"
                  onClick={() => {
                    setSport80Filter('errors');
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                    sport80Filter === 'errors'
                      ? 'bg-rose-700 dark:bg-rose-600 text-white shadow'
                      : 'bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/40 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  Missing IDs / Errors ({counts.homonym_errors?.toLocaleString() ?? 0})
                </button>
              )}
            </div>
          </div>

          {/* 3 Clear Sequential Steps */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
            {/* Step 1 */}
            <div className="p-3 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary space-y-2">
              <div>
                <div className="font-bold text-sky-800 dark:text-sky-300">Step 1: Check Sport80 Pages</div>
                <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-0.5">
                  Scrapes Sport80 and tags tickets below. Does not change any meet results.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={verifyBatchLimit}
                  onChange={(e) => setVerifyBatchLimit(Number(e.target.value))}
                  className="px-2 py-1 rounded-lg bg-app-secondary border border-app-primary text-app-primary text-[11px] focus:outline-none focus:border-sky-500"
                  title="Tickets per Sport80 verification batch"
                >
                  {[5, 10, 15, 25].map((n) => (
                    <option key={n} value={n}>{n} Tickets</option>
                  ))}
                </select>
                <label className="flex items-center gap-1 cursor-pointer select-none text-[11px] text-app-secondary">
                  <input
                    type="checkbox"
                    checked={verifyDryRun}
                    onChange={(e) => setVerifyDryRun(e.target.checked)}
                    className="rounded border-app-primary bg-app-secondary text-amber-800 dark:text-amber-500 focus:ring-0"
                  />
                  <span>Dry Run</span>
                </label>
              </div>
              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                <button
                  type="button"
                  onClick={handleVerifySport80Batch}
                  disabled={isVerifyingSport80 || isExecutingApproved}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition flex items-center gap-1.5 shadow disabled:opacity-50 cursor-pointer ${
                    verifyDryRun ? 'bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500' : 'bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500'
                  }`}
                >
                  {isVerifyingSport80 && !isVerifyLooping && !verifyingSingleId ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Play className="w-3.5 h-3.5" />
                  )}
                  <span>{verifyDryRun ? `Simulate (${verifyBatchLimit})` : `Check Next ${verifyBatchLimit}`}</span>
                </button>

                {isVerifyingSport80 &&
                activeVerifyRun &&
                (isCancellableAdminScriptRunStatus(activeVerifyRun.status) ||
                  activeVerifyRun.status === 'CANCEL_REQUESTED') ? (
                  <button
                    type="button"
                    onClick={handleCancelVerifyRun}
                    disabled={isCancellingVerify || activeVerifyRun.status === 'CANCEL_REQUESTED'}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-700 dark:bg-rose-600 hover:bg-rose-800 dark:hover:bg-rose-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isCancellingVerify || activeVerifyRun.status === 'CANCEL_REQUESTED' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isCancellingVerify || activeVerifyRun.status === 'CANCEL_REQUESTED'
                        ? 'Cancelling...'
                        : 'Cancel Run'}
                    </span>
                  </button>
                ) : !isVerifyLooping ? (
                  <button
                    type="button"
                    onClick={handleVerifySport80Loop}
                    disabled={isVerifyingSport80 || isExecutingApproved || verifyDryRun}
                    title={verifyDryRun ? 'Uncheck Dry Run to auto-loop verification batches' : 'Continuously check unverified tickets in batches until stopped'}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-40 cursor-pointer"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>Auto-Loop</span>
                  </button>
                ) : null}
                {activeVerifyRun && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${getAdminScriptRunStatusBadgeClass(activeVerifyRun.status)}`}
                  >
                    Run #{activeVerifyRun.id} • {activeVerifyRun.status}
                  </span>
                )}
              </div>
            </div>

            {/* Step 2 */}
            <div className="p-3 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary flex flex-col justify-between space-y-2">
              <div>
                <div className="font-bold text-emerald-800 dark:text-emerald-300">Step 2: Approve 100% Verified</div>
                <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-0.5">
                  Marks tickets where Sport80 matched 100% of meets as Approved. Still no meet results moved yet.
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={handleBatchApproveSport80Verified}
                  disabled={(counts.homonym_sport80_ready ?? 0) === 0 || isBatchApprovingSport80 || isVerifyingSport80}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-40 cursor-pointer"
                >
                  {isBatchApprovingSport80 ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Approve Verified ({counts.homonym_sport80_ready ?? 0})</span>
                </button>
              </div>
            </div>

            {/* Step 3 */}
            <div className="p-3 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary flex flex-col justify-between space-y-2">
              <div>
                <div className="font-bold text-purple-800 dark:text-purple-300">Step 3: Apply to Database</div>
                <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-0.5">
                  Applies all Approved shared-name tickets currently waiting in the queue (including any approved earlier, not just from Step 2) to the database and marks them Resolved.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handleExecuteApprovedSplits}
                  disabled={(counts.homonym_approved_ready ?? 0) === 0 || isExecutingApproved || isVerifyingSport80}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-purple-700 dark:bg-purple-600/80 hover:bg-purple-800 dark:hover:bg-purple-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-40 cursor-pointer"
                >
                  {isExecutingApproved && !isExecuteLooping ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                  <span>Apply Next 50</span>
                </button>
                {isExecutingApproved &&
                activeExecuteRun &&
                (isCancellableAdminScriptRunStatus(activeExecuteRun.status) ||
                  activeExecuteRun.status === 'CANCEL_REQUESTED') ? (
                  <button
                    type="button"
                    onClick={handleCancelExecuteRun}
                    disabled={isCancellingExecute || activeExecuteRun.status === 'CANCEL_REQUESTED'}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-700 dark:bg-rose-600 hover:bg-rose-800 dark:hover:bg-rose-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {isCancellingExecute || activeExecuteRun.status === 'CANCEL_REQUESTED' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isCancellingExecute || activeExecuteRun.status === 'CANCEL_REQUESTED'
                        ? 'Cancelling...'
                        : 'Cancel Run'}
                    </span>
                  </button>
                ) : !isExecuteLooping ? (
                  <button
                    type="button"
                    onClick={handleExecuteApprovedSplitsLoop}
                    disabled={(counts.homonym_approved_ready ?? 0) === 0 || isExecutingApproved || isVerifyingSport80}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-700 dark:bg-purple-600 hover:bg-purple-800 dark:hover:bg-purple-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-40 cursor-pointer"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>Apply All ({counts.homonym_approved_ready ?? 0})</span>
                  </button>
                ) : null}
                {activeExecuteRun && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${getAdminScriptRunStatusBadgeClass(activeExecuteRun.status)}`}
                  >
                    Run #{activeExecuteRun.id} • {activeExecuteRun.status}
                  </span>
                )}
                {(counts.homonym_approved_ready ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={openApprovedModal}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-app-secondary border border-app-primary text-app-secondary hover:text-app-primary transition cursor-pointer"
                  >
                    Inspect Approved ({counts.homonym_approved_ready ?? 0})
                  </button>
                )}
              </div>
            </div>
          </div>

          {isVerifyLooping && (
            <div className="px-3 py-2 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-900 dark:text-indigo-200 text-xs flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-800 dark:text-indigo-400 shrink-0" />
                <span>
                  {verifyLoopStopRequested
                    ? `Stop requested: finishing Batch #${verifyLoopBatch}...`
                    : `Auto-Loop Running: Batch #${verifyLoopBatch} in progress...`}
                  {verifyResult?.summary?.ticketsProcessed ? (
                    <span className="text-indigo-800 dark:text-indigo-300/80 ml-1.5">
                      ({verifyResult.summary.ticketsProcessed} ticket(s) checked so far across {verifyResult.batchesCompleted ?? 0} completed batch(es))
                    </span>
                  ) : null}
                </span>
              </div>
            </div>
          )}

          {verifyResult && (
            <div className={`p-3 rounded-xl border text-[11px] space-y-2.5 ${verifyResult.error ? 'bg-rose-50 dark:bg-rose-950/20 border-rose-500/40' : 'bg-app-primary dark:bg-white/[0.03] border-app-primary'}`}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`font-bold ${verifyResult.error ? 'text-rose-800 dark:text-rose-300' : verifyResult.isDryRun ? 'text-amber-800 dark:text-amber-300' : 'text-sky-800 dark:text-sky-300'}`}>
                    {verifyResult.error
                      ? 'Sport80 Verification Log (Stopped on Error)'
                      : verifyResult.isDryRun
                        ? 'Sport80 Verification Log (Dry Run: Nothing Saved)'
                        : verifyResult.batchesCompleted && verifyResult.batchesCompleted > 1
                          ? `Sport80 Verification Log (Auto-Loop: ${verifyResult.batchesCompleted} Batches)`
                          : 'Sport80 Verification Log (Live Run: Tickets Tagged)'}
                  </span>
                  {verifyResult.stopReason && !isVerifyLooping && (
                    <span className="px-2 py-0.5 rounded text-[10px] bg-app-secondary border border-app-primary text-app-secondary">
                      {verifyResult.stopReason}
                    </span>
                  )}
                  {formatElapsedDuration(verifyResult.executionTimeMs) && (
                    <span className="text-[10px] text-app-tertiary dark:text-app-muted font-mono">
                      ({formatElapsedDuration(verifyResult.executionTimeMs)}
                      {typeof verifyResult.summary?.memberPagesScraped === 'number'
                        ? `, ${verifyResult.summary.memberPagesScraped} Sport80 pages checked`
                        : ''})
                    </span>
                  )}
                </div>
                {verifyResult.logs && (
                  <button
                    type="button"
                    onClick={() => setShowVerifyLogs((p) => !p)}
                    className="px-2 py-0.5 rounded bg-app-secondary border border-app-primary text-[10px] text-app-secondary hover:text-app-primary inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Terminal className="w-3 h-3 text-sky-800 dark:text-sky-400" />
                    <span>{showVerifyLogs ? 'Hide Log' : 'Show Log'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap text-[11px]">
                <span className="px-2 py-0.5 rounded bg-app-secondary border border-app-primary text-app-primary font-medium">
                  {verifyResult.summary?.ticketsProcessed ?? 0} Tickets Checked
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-medium">
                  {verifyResult.summary?.verifiedNoChangesNeeded ?? 0} Already Correct (0 Moves Needed)
                </span>
                <span className="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-800 dark:text-sky-300 font-medium">
                  {verifyResult.summary?.verifiedComplete ?? 0} Moves Ready (100% Matched)
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-medium">
                  {verifyResult.summary?.partial ?? 0} Needs Manual Review (Partial)
                </span>
                {(verifyResult.summary?.missingInternalIds ?? 0) > 0 && (
                  <span className="px-2 py-0.5 rounded bg-app-primary dark:bg-white/5 border border-app-primary text-app-tertiary dark:text-app-muted font-medium">
                    {verifyResult.summary.missingInternalIds} Missing Sport80 IDs
                  </span>
                )}
                {(verifyResult.summary?.scrapeErrors ?? 0) > 0 && (
                  <span className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-300 font-medium">
                    {verifyResult.summary.scrapeErrors} Scrape Errors
                  </span>
                )}
              </div>

              {showVerifyLogs && verifyResult.logs && (
                <pre className="bg-app-primary text-app-primary dark:bg-black/50 dark:text-slate-200 p-2.5 rounded-lg text-[10px] font-mono max-h-72 overflow-y-auto whitespace-pre-wrap">
                  {verifyResult.logs}
                </pre>
              )}
            </div>
          )}

          {isExecuteLooping && (
            <div className="px-3 py-2 rounded-xl bg-purple-500/10 border border-purple-500/30 text-purple-900 dark:text-purple-200 text-xs flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-800 dark:text-purple-400 shrink-0" />
                <span>
                  {executeLoopStopRequested
                    ? `Stop requested: finishing Apply Batch #${executeLoopBatch}...`
                    : `Applying Approved Splits: Batch #${executeLoopBatch} in progress...`}
                  {executeSummary ? (
                    <span className="text-purple-800 dark:text-purple-300/80 ml-1.5">
                      ({executeSummary.successful} resolved, {executeSummary.failed} failed across {executeSummary.batchesCompleted} completed batch(es))
                    </span>
                  ) : null}
                </span>
              </div>
            </div>
          )}

          {executeLogs && (
            <div className="p-3 rounded-xl bg-purple-50 dark:bg-purple-950/20 border border-purple-500/30 text-[11px] space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-purple-800 dark:text-purple-300">
                    Execute Approved Splits Log
                    {executeSummary && executeSummary.batchesCompleted > 1
                      ? ` (${executeSummary.batchesCompleted} Batches)`
                      : ''}
                  </span>
                  {executeSummary?.stopReason && !isExecuteLooping && (
                    <span className="px-2 py-0.5 rounded text-[10px] bg-app-secondary border border-app-primary text-app-secondary">
                      {executeSummary.stopReason}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowExecuteLogs((p) => !p)}
                  className="px-2 py-0.5 rounded bg-app-secondary border border-app-primary text-[10px] text-app-secondary hover:text-app-primary inline-flex items-center gap-1 cursor-pointer"
                >
                  <Terminal className="w-3 h-3 text-purple-800 dark:text-purple-400" />
                  <span>{showExecuteLogs ? 'Hide Log' : 'Show Log'}</span>
                </button>
              </div>
              {executeSummary && (
                <div className="flex items-center gap-2 flex-wrap text-[11px]">
                  <span className="px-2 py-0.5 rounded bg-app-secondary border border-app-primary text-app-primary font-medium">
                    {executeSummary.processed} Processed
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-medium">
                    {executeSummary.successful} Resolved
                  </span>
                  {executeSummary.failed > 0 && (
                    <span className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-300 font-medium">
                      {executeSummary.failed} Failed
                    </span>
                  )}
                </div>
              )}
              {showExecuteLogs && (
                <pre className="bg-app-primary text-app-primary dark:bg-black/50 dark:text-slate-200 p-2.5 rounded-lg text-[10px] font-mono max-h-80 overflow-y-auto whitespace-pre-wrap">
                  {executeLogs}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {/* Batch Undo Banner for Approved items */}
      {selectedStatus === 'APPROVED' && recentBatch && (
        <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-800 dark:text-indigo-300 flex items-center justify-between gap-3 text-xs shadow-sm">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-800 dark:text-indigo-400 flex-shrink-0" />
            <span>
              <strong>Recent Batch:</strong> {recentBatch.count} items approved at {recentBatch.date} EDT.
            </span>
          </div>
          <button
            onClick={handleUndoBatch}
            disabled={actionInProgress === 'batch_undo'}
            className="px-3 py-1 rounded-lg bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white font-semibold transition flex items-center gap-1.5 shadow disabled:opacity-50"
          >
            {actionInProgress === 'batch_undo' ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
            <span>Undo Batch & Restore All to Pending</span>
          </button>
        </div>
      )}

      {/* 4. Global Status Notice */}
      {statusNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 flex-wrap ${statusNotice.type === 'success'
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
            : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
            }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {statusNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-800 dark:text-emerald-400 flex-shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 flex-shrink-0" />
            )}
            <span>{statusNotice.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {statusNotice.action && (
              <button
                type="button"
                onClick={statusNotice.action.onClick}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[11px] font-semibold bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white transition cursor-pointer shadow"
              >
                <span>{statusNotice.action.label}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="p-1 rounded hover:bg-app-surface dark:hover:bg-white/10 text-app-tertiary dark:text-app-muted hover:text-app-primary transition cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 5. Loading State */}
      {loading && (
        <div className="p-12 text-center rounded-2xl card-primary text-app-secondary space-y-2 shadow-sm">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-indigo-800 dark:text-indigo-400" />
          <p className="text-xs">Loading queue items...</p>
        </div>
      )}

      {/* 6. Empty State */}
      {!loading && items.length === 0 && (
        <div className="p-12 text-center rounded-2xl card-primary text-app-secondary space-y-2 shadow-sm">
          <CheckCircle2 className="w-8 h-8 text-emerald-800 dark:text-emerald-400 mx-auto" />
          <h4 className="text-sm font-semibold text-app-primary">No Review Items Found</h4>
          <p className="text-xs text-app-tertiary dark:text-app-muted max-w-md mx-auto">
            {searchQuery
              ? `No results matching "${searchQuery}" in ${activeCategory} (${selectedStatus}).`
              : `All items under ${activeCategory} with status ${selectedStatus} have been resolved.`}
          </p>
        </div>
      )}

      {/* 7. Review Cards List */}
      {!loading && items.length > 0 && (
        <div className="space-y-6">
          {items.map((item) => {
            if (isAliasReviewCategory(item.category)) {
              return (
                <AliasDecoupleReviewCard
                  key={item.id}
                  item={item}
                  onOpenTicket={onOpenTicket}
                  onResolved={(summaryMessage) => {
                    setStatusNotice({ text: summaryMessage, type: 'success' });
                    fetchData();
                  }}
                />
              );
            }

            if (isIdentityConflictCategory(item.category)) {
              return (
                <IdentityConflictAlertCard
                  key={item.id}
                  item={item}
                  onResolved={(summaryMessage) => {
                    setStatusNotice({ text: summaryMessage, type: 'success' });
                    fetchData({ preserveNotice: true });
                  }}
                  onPromoted={(payload) => {
                    setItems((prev) => prev.filter((i) => i.id !== payload.alertId));
                    setTotalItems((prev) => Math.max(0, prev - 1));
                    setStatusNotice({
                      text: payload.summaryMessage,
                      type: 'success',
                      action: {
                        label: 'Open Staged Review Card',
                        onClick: () => {
                          const targetCat = payload.dashboardFilter as ReviewCategory;
                          setActiveCategory(targetCat);
                          setSelectedStatus('PENDING');
                          setSearchQuery(payload.searchHint);
                          setPage(1);
                          fetchData({
                            category: targetCat,
                            status: 'PENDING',
                            page: 1,
                            search: payload.searchHint,
                          });
                        },
                      },
                    });
                    fetchData({ preserveNotice: true });
                  }}
                />
              );
            }

            const isActing = actionInProgress === item.id;
            const isExpanded = expandedCards[item.id] ?? false;
            const ev = item.evidence || {};
            const isDistinctSport80Collision = Boolean(
              ['duplicate_profile', 'name_change_merge', 'data_hygiene_typo'].includes(item.category) &&
              (ev.distinct_internal_id_collision ||
                ev.issue_type === 'membership_number_collision' ||
                (ev.secondary_lifter?.internal_id &&
                  ev.primary_lifter?.internal_id &&
                  String(ev.secondary_lifter.internal_id) !== String(ev.primary_lifter.internal_id)))
            );
            const isCollisionAcked = Boolean(collisionAckMap[item.id]);

            // Bi-directional USAW consolidation: smart default for duplicate_profile (has Sport80 ID -> more results -> lower lifter_id)
            const rawSecLifter = ev.secondary_lifter || {};
            const rawPriLifter = ev.primary_lifter || {};
            const rawSecId = Number(rawSecLifter.lifter_id || item.primary_entity_id || 0);
            const rawPriId = Number(rawPriLifter.lifter_id || item.candidate_entity_id || 0);
            const rawSecResults: any[] = Array.isArray(ev.secondary_results) ? ev.secondary_results : [];
            const rawPriResults: any[] = Array.isArray(ev.primary_results) ? ev.primary_results : [];
            const defaultUsawSwapped = (() => {
              if (item.status !== 'PENDING' && ev.merge_backup?.direction_reversed !== undefined) {
                return Boolean(ev.merge_backup.direction_reversed);
              }
              if (ev.staged_direction_preferred) return false;
              if (item.category !== 'duplicate_profile') return false;
              const secHasMem = Boolean(rawSecLifter.membership_number && String(rawSecLifter.membership_number).trim());
              const priHasMem = Boolean(rawPriLifter.membership_number && String(rawPriLifter.membership_number).trim());
              if (secHasMem !== priHasMem) return secHasMem;
              const secHasS80 = Boolean(rawSecLifter.internal_id);
              const priHasS80 = Boolean(rawPriLifter.internal_id);
              if (secHasS80 !== priHasS80) return secHasS80;
              if (rawSecResults.length !== rawPriResults.length) {
                return rawSecResults.length > rawPriResults.length;
              }
              if (rawSecId && rawPriId && rawSecId !== rawPriId) {
                return rawSecId < rawPriId;
              }
              return false;
            })();
            const isUsawSwapped = usawSwapMap[item.id] !== undefined ? usawSwapMap[item.id] : defaultUsawSwapped;
            const effSecLifter = isUsawSwapped ? rawPriLifter : rawSecLifter;
            const effPriLifter = isUsawSwapped ? rawSecLifter : rawPriLifter;
            const effSecId = isUsawSwapped ? rawPriId : rawSecId;
            const effPriId = isUsawSwapped ? rawSecId : rawPriId;
            const effSecResults = isUsawSwapped ? rawPriResults : rawSecResults;
            const effPriResults = isUsawSwapped ? rawSecResults : rawPriResults;

            return (
              <div
                key={item.id}
                className={`card-primary space-y-4 p-5 rounded-2xl transition hover:border-[color:var(--border-hover)] shadow-lg hover:shadow-xl dark:shadow-2xl dark:shadow-black/60 ${getCategoryAccentBorder(item.category)}`}
              >
                {/* Top Row: Title, Confidence, Category Chip, and Actions */}
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-app-primary">
                        {item.category === 'homonym_split' && (ev.operation_type === 'scorecard_attribution' || item.title.includes('Collapsed'))
                          ? `${ev.athlete_name || ev.split_plan?.originalAthleteName || 'Athlete'} (Scorecard Attribution Across ${(ev.split_plan?.splits || ev.split_plan?.athletes || []).length || 4} Distinct Athletes)`
                          : item.category === 'iwf_duplicate'
                            ? (ev.scraped_bio || ev.db_bio || ev.scraped_iwf_id)
                              ? `${ev.db_name || 'DB Athlete'} ↔ ${ev.scraped_name || 'Scraped Athlete'} (IWF ↔ IWF Bio-Page Conflict)`
                              : `${ev.athlete_name || item.title.replace(/^IWF Same-Meet Duplicate:\s*/i, '').split('(')[0].trim()}${ev.db_lifter_id ? ` (Database Lifter #${ev.db_lifter_id})` : ''} • ${ev.iwf_meet_id ? `Official IWF Event #${ev.iwf_meet_id}` : `Database Meet #${ev.db_meet_id || 'Unknown'}`}`
                            : item.title}
                      </span>
                      {isDistinctSport80Collision ? (
                        <>
                          {item.confidence_score != null && getConfidenceBadge(item.confidence_score)}
                          <span
                            className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/40"
                            title="Two distinct Sport80 member IDs share this USAW membership number. Verify both Sport80 profiles carefully before consolidating."
                          >
                            Issue: Membership Number Collision
                          </span>
                        </>
                      ) : item.category === 'duplicate_profile' ? (
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/30"
                          title="Two separate lifter records exist in the database for this member number with the same name. Approving will merge all scorecards onto a single canonical profile."
                        >
                          Issue: Duplicate Profile Records
                        </span>
                      ) : item.category === 'data_hygiene_typo' ? (
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/30"
                          title="An email address, numeric token, or clerical error was recorded as the lifter name. Approving will sanitize the name and consolidate scorecards to the verified member record."
                        >
                          Issue: Roster Data Artifact
                        </span>
                      ) : item.category === 'name_change_merge' ? (
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                          title="Competitions exist under two different names for this athlete. Approving preserves former-name timeline provenance on the athlete's public profile."
                        >
                          Issue: Athlete Name Transition
                        </span>
                      ) : item.category === 'iwf_duplicate' ? (
                        <span
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                          title={(ev.scraped_bio || ev.db_bio || ev.scraped_iwf_id)
                            ? 'Two different official IWF athlete IDs matched by name during --sync-names, with inconclusive bio-page metadata. Review to link as an IWF ↔ IWF alias or reject as distinct athletes.'
                            : 'Multiple distinct meet results with identical or closely matching athlete names were recorded in this single competition. Review whether these represent one athlete contesting dual weight classes or distinct individuals.'}
                        >
                          {(ev.scraped_bio || ev.db_bio || ev.scraped_iwf_id)
                            ? 'Issue: IWF ↔ IWF Bio Conflict'
                            : 'Issue: Same-Meet Name Collision'}
                        </span>
                      ) : (
                        <>
                          {item.category !== 'homonym_split' && getConfidenceBadge(item.confidence_score)}
                          <span
                            className="px-2 py-0.5 rounded text-[10px] font-semibold bg-app-tertiary text-app-secondary border border-app-primary"
                            title={
                              item.category === 'homonym_split'
                                ? 'Separation of distinct athletes who share the same name'
                                : 'Linking domestic USAW and international IWF profiles for the same athlete'
                            }
                          >
                            {item.category === 'homonym_split'
                              ? 'Shared-Name Separation'
                              : 'Cross-Federation Alias'}
                          </span>
                        </>
                      )}
                      {ev.operation_type && (
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${ev.operation_type === 'scorecard_attribution'
                          ? 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800/60'
                          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60'
                          }`}>
                          {ev.operation_type === 'scorecard_attribution'
                            ? 'Scorecard Attribution'
                            : 'Identity Split'}
                        </span>
                      )}
                      {(() => {
                        if (item.status === 'PENDING') {
                          return (
                            <span
                              className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30"
                              title="Item is staged and pending administrative decision."
                            >
                              Status: Pending Review
                            </span>
                          );
                        }
                        let statusText = item.status;
                        let statusTitle = '';
                        if (item.status === 'APPROVED') {
                          if (item.category === 'name_change_merge') {
                            const canonical = ev.candidate_name || ev.canonical_name || 'Canonical Profile';
                            statusText = `Merged into ${canonical}`;
                            statusTitle = `Historical competition results were reassigned to ${canonical}, duplicate record removed, and public profile former-name notice updated.`;
                          } else if (item.category === 'duplicate_profile') {
                            statusText = 'Consolidated into Single Profile';
                            statusTitle = 'All split competition results were consolidated onto a single profile and duplicate lifter records removed.';
                          } else if (item.category === 'data_hygiene_typo') {
                            statusText = 'Name Sanitized & Consolidated';
                            statusTitle = 'Invalid scraper artifacts sanitized and competition results consolidated onto the official member profile.';
                          } else if (item.category === 'homonym_split') {
                            statusText = 'Approved (Waiting to Apply)';
                            statusTitle = 'Approved in review queue and waiting for Step 3 (Apply to Database) to execute.';
                          } else if (item.category === 'cross_federation') {
                            statusText = 'Federation Profiles Linked';
                            statusTitle = 'USAW and IWF profiles linked in athlete_aliases.';
                          } else if (item.category === 'iwf_duplicate') {
                            const actionType = ev.repair_execution?.action_type;
                            if (ev.split_profile_backup) {
                              const splitCount = ev.split_profile_backup.moved_results?.length ?? 0;
                              statusText = `Split ${splitCount} Result(s) to IWF #${ev.scraped_iwf_id || item.candidate_entity_id}`;
                              statusTitle = `Separated ${splitCount} meet result(s) onto distinct profile DB #${ev.split_profile_backup.to_db_lifter_id} (no alias link).`;
                            } else if (ev.migrated_profile_backup) {
                              statusText = `Migrated Results to IWF #${ev.scraped_iwf_id || item.candidate_entity_id} & Linked`;
                              statusTitle = 'Reassigned meet results onto the new IWF ID and linked both IWF profiles in athlete_aliases.';
                            } else if (ev.linked_second_db_lifter_id) {
                              statusText = 'IWF ↔ IWF Profiles Linked';
                              statusTitle = `Linked DB #${item.primary_entity_id || ev.db_lifter_id} ↔ DB #${ev.linked_second_db_lifter_id} in athlete_aliases.`;
                            } else if (actionType === 'NEW_ATHLETE_CREATED') {
                              statusText = `Split to New Profile (#${ev.repair_execution.provisioned_db_lifter_id})`;
                              statusTitle = 'Meet result reassigned to newly provisioned IWF athlete profile with manual_override lock.';
                            } else if (actionType === 'SCORECARD_REASSIGNED') {
                              statusText = 'Result Reassigned';
                              statusTitle = 'Meet result re-attributed to existing IWF athlete profile with manual_override lock.';
                            } else if (actionType === 'SCORECARD_PURGED') {
                              statusText = 'Erroneous Result Deleted';
                              statusTitle = 'Erroneous meet result removed from iwf_meet_results with backup snapshot stored in evidence.';
                            } else {
                              statusText = 'Dual Entry Confirmed (Resolved)';
                              statusTitle = 'Dual weight-class entries verified as legitimately belonging to this single athlete.';
                            }
                          }
                        } else if (item.status === 'RESOLVED') {
                          statusText = item.category === 'homonym_split'
                            ? 'Resolved (Applied to Database)'
                            : 'Resolved';
                          statusTitle = item.category === 'homonym_split'
                            ? 'Shared-name split has been executed in the database and marked Resolved.'
                            : 'Review item has been executed and marked Resolved.';
                        } else if (item.status === 'REJECTED') {
                          statusText = 'Flag Dismissed (Database Unchanged)';
                          statusTitle = 'The flag was dismissed and no database records were modified.';
                        }

                        return (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${item.status === 'APPROVED'
                              ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-500/40'
                              : item.status === 'RESOLVED'
                                ? 'bg-sky-500/20 text-sky-800 dark:text-sky-300 border border-sky-500/40'
                                : 'bg-rose-500/20 text-rose-800 dark:text-rose-300 border border-rose-500/40'
                              }`}
                            title={statusTitle}
                          >
                            {statusText}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="text-[11px] text-app-tertiary dark:text-app-muted flex items-center gap-2 flex-wrap">
                      {(() => {
                        const prov = getProvenanceTelemetry(item);
                        return (
                          <span
                            className="cursor-help underline decoration-dotted decoration-[color:var(--text-muted)]"
                            title={prov.title}
                          >
                            {prov.label}
                          </span>
                        );
                      })()}
                      {item.resolved_at && (
                        <>
                          <span>•</span>
                          <span className="text-app-secondary">
                            {item.status === 'APPROVED' ? 'Approved' : 'Resolved'}
                            {item.resolved_by ? ` by ${item.resolved_by}` : ''} on {formatEasternDateTime(item.resolved_at)}
                          </span>
                        </>
                      )}
                      {ev.issue_ticket_number && (
                        <>
                          <span>•</span>
                          {onOpenTicket ? (
                            <button
                              type="button"
                              onClick={() => onOpenTicket(String(ev.issue_ticket_number))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-semibold transition cursor-pointer"
                              title={`Open User Issue Ticket ${ev.issue_ticket_number}`}
                            >
                              <span>Ticket {String(ev.issue_ticket_number)}</span>
                            </button>
                          ) : (
                            <Link
                              href={`/admin/review?tab=issue_tickets&search=${encodeURIComponent(String(ev.issue_ticket_number))}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-semibold transition"
                            >
                              <span>Ticket {String(ev.issue_ticket_number)}</span>
                            </Link>
                          )}
                        </>
                      )}
                      {ev.admin_notes && (
                        <>
                          <span>•</span>
                          <span className="text-indigo-800 dark:text-indigo-300 flex items-center gap-1 font-medium">
                            <FileText className="w-3 h-3" /> Note attached
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Actions Header */}
                  <div className="flex items-center gap-2">
                    {/* Add Notes Button */}
                    <button
                      onClick={() => {
                        setNoteModalError(null);
                        setNoteModalItem({ id: item.id, title: item.title });
                        setModalNotesText(ev.admin_notes || '');
                      }}
                      className="p-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-app-primary transition"
                      title="Add or Edit Reviewer Notes (does not approve or reject)"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>

                    {item.status === 'PENDING' && (
                      <>
                        {(item.category === 'homonym_split' || item.category === 'iwf_duplicate' || item.category === 'cross_federation') ? null : (() => {
                          const isSingleProfileTypo =
                            item.category === 'data_hygiene_typo' &&
                            (item.primary_entity_type === 'owlcms_lifters' ||
                              item.primary_entity_type === 'iwf_lifters');
                          const typoDraft = singleTypoDraftMap[item.id] ?? {
                            proposedCanonicalName: String(ev.proposed_canonical_name || ''),
                            suppressOriginalName:
                              ev.suppress_original_name !== undefined
                                ? Boolean(ev.suppress_original_name)
                                : true,
                          };
                          return (
                            <button
                              onClick={() => {
                                const extraEv: Record<string, any> = {};
                                if (isSingleProfileTypo) {
                                  extraEv.proposed_canonical_name = typoDraft.proposedCanonicalName.trim();
                                  extraEv.suppress_original_name = typoDraft.suppressOriginalName;
                                } else if (['duplicate_profile', 'name_change_merge', 'data_hygiene_typo'].includes(item.category) && effSecId && effPriId) {
                                  extraEv.source_lifter_id = effSecId;
                                  extraEv.target_lifter_id = effPriId;
                                }
                                if (item.category === 'name_change_merge') {
                                  extraEv.display_former_name = getFormerNameDisplay(item);
                                }
                                handleResolve(item.id, 'APPROVED', undefined, Object.keys(extraEv).length > 0 ? extraEv : undefined);
                              }}
                              disabled={
                                isActing ||
                                (isDistinctSport80Collision && !isCollisionAcked) ||
                                (isSingleProfileTypo && !typoDraft.proposedCanonicalName.trim())
                              }
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition flex items-center gap-1.5 shadow disabled:opacity-50 ${
                                isDistinctSport80Collision
                                  ? 'bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500'
                                  : 'bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500'
                              }`}
                              title={
                                isSingleProfileTypo
                                  ? `Applies canonical display name "${typoDraft.proposedCanonicalName.trim() || '...'}" via resolve_name_typo_review and queues shard rebuild`
                                  : isDistinctSport80Collision && !isCollisionAcked
                                    ? 'Distinct Sport80 IDs detected. Confirm the collision acknowledgment checkbox below before approving consolidation.'
                                    : item.category === 'name_change_merge'
                                      ? `Consolidates Lifter ID ${effSecId} → Lifter ID ${effPriId} (${effPriLifter.athlete_name || ev.candidate_name || 'canonical profile'}), archives the source row, and rebuilds athlete profile`
                                      : item.category === 'duplicate_profile'
                                        ? `Consolidates Lifter ID ${effSecId} → Lifter ID ${effPriId} and deletes the obsolete secondary row`
                                        : `Sanitizes corrupt scraper artifacts and consolidates Lifter ID ${effSecId} → Lifter ID ${effPriId}`
                              }
                            >
                              {isActing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                              <span>{(() => {
                                if (isSingleProfileTypo) return 'Approve Canonical Name';
                                if (item.category === 'duplicate_profile') return 'Approve Profile Consolidation';
                                if (item.category === 'data_hygiene_typo') return 'Approve Data Sanitization';
                                if (item.category === 'name_change_merge') return 'Approve Name Change & Merge';
                                return 'Approve';
                              })()}</span>
                            </button>
                          );
                        })()}
                        {item.category === 'duplicate_profile' && effSecResults.length > 0 && (() => {
                          const selectedUsawIds = usawDupSelections[item.id] || [];
                          const priTargetName =
                            effPriLifter?.athlete_name ||
                            ev.canonical_name ||
                            ev.candidate_name ||
                            'Primary Profile';
                          const priTargetMember = effPriLifter?.membership_number || ev.membership_number || null;
                          const priTargetIdLabel = priTargetMember
                            ? `Lifter #${effPriId} • Member #${priTargetMember}`
                            : `Lifter ID ${effPriId}`;
                          return (
                            <button
                              onClick={() =>
                                handleResolve(item.id, 'APPROVED', undefined, {
                                  repair_action: 'SELECTIVE_USAW_MOVE',
                                  selected_result_ids: selectedUsawIds,
                                  source_lifter_id: effSecId,
                                  target_lifter_id: effPriId,
                                })
                              }
                              disabled={isActing || selectedUsawIds.length === 0}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-purple-700 dark:bg-purple-600 hover:bg-purple-800 dark:hover:bg-purple-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-50"
                              title={`Move only the selected meet results from Lifter ID ${effSecId} onto Lifter ID ${effPriId} and keep Lifter ID ${effSecId} intact with its remaining results`}
                            >
                              <GitFork className="w-3.5 h-3.5" />
                              <span>Move {selectedUsawIds.length} Selected → {priTargetName} ({priTargetIdLabel})</span>
                            </button>
                          );
                        })()}
                        {item.category !== 'homonym_split' && item.category !== 'iwf_duplicate' && item.category !== 'cross_federation' && (
                          <button
                            onClick={() => handleResolve(item.id, 'REJECTED')}
                            disabled={isActing}
                            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-app-primary bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-rose-900 dark:hover:text-rose-400 transition flex items-center gap-1.5 disabled:opacity-50"
                            title="Declines the suggestion and leaves all database records untouched"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject Proposal (Leave Database Unchanged)</span>
                          </button>
                        )}
                      </>
                    )}

                    {item.status !== 'PENDING' && (
                      <button
                        onClick={() => handleResolve(item.id, 'PENDING')}
                        disabled={isActing}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30 transition flex items-center gap-1.5 disabled:opacity-50"
                        title="Revert this item back to Pending status"
                      >
                        {isActing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                        <span>Revert to Pending</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Card Action Error */}
                {cardErrors[item.id] && (
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/40 text-rose-800 dark:text-rose-300 text-xs flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0" />
                      <span className="break-words">{cardErrors[item.id]}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setCardErrors((prev) => {
                          const next = { ...prev };
                          delete next[item.id];
                          return next;
                        })
                      }
                      className="text-rose-800 dark:text-rose-400 hover:text-rose-900 dark:hover:text-rose-200 text-xs font-semibold shrink-0 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {/* Stream-Specific Content Body */}

                {/* 1. Stream: homonym_split */}
                {item.category === 'homonym_split' && (() => {
                  const splitPlan = ev.split_plan || {};
                  const splitsList: any[] = splitPlan.splits || splitPlan.athletes || [];
                  const unidentifiedMeets: any[] = splitPlan.unidentifiedCompetitions || [];
                  const athleteName = ev.athlete_name || splitPlan.originalAthleteName || item.title;
                  const itemAssignments = meetAssignments[item.id] || {};
                  const hasUnsavedAssignments = Object.keys(itemAssignments).length > 0;
                  const originalInternalId = ev.primary_internal_id || ev.original_internal_id;
                  const liveTotalMeets = splitsList.reduce((acc: number, s: any) => acc + (typeof s.live_meet_count === 'number' ? s.live_meet_count : 0), 0);
                  const sortedContestedMeets = [...unidentifiedMeets].sort((a: any, b: any) => {
                    const dateA = a.date ? new Date(a.date).getTime() : 0;
                    const dateB = b.date ? new Date(b.date).getTime() : 0;
                    return dateA - dateB;
                  });

                  const s80 = ev.sport80_verification;
                  const s80Status = s80?.status as string | undefined;
                  const s80Reassignments: any[] = Array.isArray(s80?.reassignments) ? s80.reassignments : [];
                  const s80Siblings: any[] = Array.isArray(s80?.siblings) ? s80.siblings : [];
                  const s80Ambiguous: any[] = Array.isArray(s80?.ambiguous_scorecards) ? s80.ambiguous_scorecards : [];
                  const s80Unmatched: any[] = Array.isArray(s80?.unmatched_scorecards) ? s80.unmatched_scorecards : [];

                  return (
                    <div className="space-y-3.5">
                      {/* Compact IWF-style Summary & Sport80 Verification Header Bar */}
                      <div className="p-3 bg-app-primary dark:bg-white/[0.02] border border-app-primary rounded-xl text-xs space-y-2.5">
                        <div className="flex items-center justify-between gap-2.5 flex-wrap">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            {item.primary_entity_id > 0 ? (
                              <Link
                                href={`/athlete/u-${item.primary_entity_id}`}
                                target="_blank"
                                className="font-bold text-app-primary hover:text-indigo-900 dark:hover:text-indigo-400 hover:underline inline-flex items-center gap-1"
                              >
                                {athleteName}
                                <ExternalLink className="w-3 h-3 text-app-tertiary dark:text-app-muted" />
                              </Link>
                            ) : (
                              <Link
                                href={`/athlete/${ev.name_slug || encodeURIComponent(athleteName.toLowerCase().trim().replace(/\s+/g, '-'))}`}
                                target="_blank"
                                className="font-bold text-app-primary hover:text-indigo-900 dark:hover:text-indigo-400 hover:underline inline-flex items-center gap-1"
                              >
                                {athleteName}
                                <ExternalLink className="w-3 h-3 text-app-tertiary dark:text-app-muted" />
                              </Link>
                            )}
                            <span className="text-[11px] text-app-secondary">
                              <strong className="text-indigo-800 dark:text-indigo-400">{splitsList.length || 2}</strong> Candidates
                              {' • '}
                              <strong className="text-app-primary">{liveTotalMeets || ev.total_competitions || '-'}</strong> Meets
                              {unidentifiedMeets.length > 0 && (
                                <>
                                  {' • '}
                                  <strong className="text-amber-800 dark:text-amber-400">{unidentifiedMeets.length} Flagged</strong>
                                </>
                              )}
                            </span>

                            {s80 ? (
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                  s80Status === 'VERIFIED_NO_CHANGES_NEEDED'
                                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                                    : s80Status === 'VERIFIED_COMPLETE'
                                      ? 'bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-500/30'
                                      : s80Status === 'PARTIAL'
                                        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                                        : 'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/30'
                                }`}
                              >
                                {s80Status === 'VERIFIED_NO_CHANGES_NEEDED'
                                  ? 'Sport80: Verified (No Changes)'
                                  : s80Status === 'VERIFIED_COMPLETE'
                                    ? `Sport80: ${s80Reassignments.length} Move(s) Ready`
                                    : s80Status === 'PARTIAL'
                                      ? `Sport80: Partial (${s80Unmatched.length + s80Ambiguous.length} Unmatched)`
                                      : s80Status === 'MISSING_INTERNAL_IDS'
                                        ? 'Sport80: Missing IDs'
                                        : 'Sport80: Scrape Error'}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-app-primary dark:bg-white/[0.04] text-app-tertiary dark:text-app-muted border border-app-primary dark:border-white/10">
                                Sport80: Not Checked
                              </span>
                            )}
                            {s80?.verified_at && (
                              <span className="text-[10px] text-app-tertiary dark:text-app-muted">
                                {formatEasternDateTime(s80.verified_at)}
                              </span>
                            )}
                          </div>

                          {item.status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={isVerifyingSport80}
                              onClick={() => handleVerifySingleTicket(item.id, Boolean(s80))}
                              className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-800 dark:text-sky-300 border border-sky-500/30 text-[11px] font-semibold transition flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                            >
                              {verifyingSingleId === item.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3 h-3" />
                              )}
                              <span>{s80 ? 'Re-Verify with Sport80' : 'Verify with Sport80'}</span>
                            </button>
                          )}
                        </div>

                        {s80Reassignments.length > 0 && (
                          <div className="space-y-1 pt-1 border-t border-app-primary dark:border-white/5">
                            <div className="text-[11px] font-semibold text-sky-800 dark:text-sky-300">
                              Sport80 Verified Reassignments ({s80Reassignments.length}):
                            </div>
                            <div className="max-h-44 overflow-y-auto rounded-lg border border-app-primary dark:border-white/10 bg-app-primary dark:bg-black/25 divide-y divide-[color:var(--border-primary)] dark:divide-white/5">
                              {s80Reassignments.map((r: any, idx: number) => (
                                <div key={r.result_id ?? idx} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
                                  <span className="flex items-center gap-2 min-w-0">
                                    <span className="font-mono text-app-tertiary dark:text-app-muted shrink-0">{r.date || '-'}</span>
                                    <span className="text-app-primary truncate">{r.meet_name || `Meet #${r.meet_id}`}</span>
                                    <span className="font-mono text-[10px] text-app-secondary shrink-0">
                                      {r.weight_class || '-'} • Total: {r.total ?? '-'}
                                    </span>
                                  </span>
                                  <span className="font-mono text-[10px] text-sky-800 dark:text-sky-300 shrink-0">
                                    DB #{r.from_lifter_id} → DB #{r.to_lifter_id}
                                    {r.to_membership_number ? ` (#${r.to_membership_number})` : ''}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {(s80Unmatched.length > 0 || s80Ambiguous.length > 0) && (
                          <div className="pt-1 border-t border-app-primary dark:border-white/5 space-y-1">
                            <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                              Sport80 Could Not Match ({s80Unmatched.length + s80Ambiguous.length}):
                            </div>
                            <div className="space-y-1">
                              {[...s80Unmatched.map((u: any) => ({ ...u, _reason: 'Not found on any candidate Sport80 page' })), ...s80Ambiguous.map((a: any) => ({ ...a, _reason: 'Matched multiple candidates on Sport80' }))].map((u: any, idx: number) => (
                                <div key={u.result_id ?? idx} className="text-[11px] text-amber-900 dark:text-amber-200/90 flex items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1">
                                  <span className="truncate">
                                    <strong className="text-amber-800 dark:text-amber-300">{u.meet_name || `Meet #${u.meet_id ?? '?'}`}</strong>
                                    {u.date ? ` (${formatDisplayDate(u.date)})` : ''}
                                    {u.weight_class ? ` • ${u.weight_class}` : ''}
                                    {u.total != null ? ` • Total: ${u.total}` : ''}
                                  </span>
                                  <span className="text-[10px] text-amber-800 dark:text-amber-300/80 shrink-0">{u._reason}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Distinct Athlete Split Cards (Side-by-Side IWF-style Grid) */}
                      <div className={`grid ${splitsList.length <= 1 ? 'grid-cols-1 max-w-md' :
                        splitsList.length === 2 ? 'grid-cols-1 sm:grid-cols-2' :
                          splitsList.length === 3 ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' :
                            splitsList.length === 4 ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4' :
                              'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                        } gap-3`}>
                        {splitsList.map((split: any, sIdx: number) => {
                          const internalId = split.internal_id || (ev.internal_ids && ev.internal_ids[sIdx]);
                          const membershipNum = split.membershipNumber || split.membership_number;
                          const matchedSibling = s80Siblings.find((sib: any) =>
                            (split.lifter_id && sib.lifter_id && Number(sib.lifter_id) === Number(split.lifter_id)) ||
                            (internalId && sib.internal_id && String(sib.internal_id) === String(internalId)) ||
                            (membershipNum && sib.membership_number && String(sib.membership_number) === String(membershipNum))
                          );
                          const sport80Url = matchedSibling?.member_url || (internalId ? `https://usaweightlifting.sport80.com/public/rankings/member/${internalId}` : null);
                          const sport80MeetCount = typeof matchedSibling?.sport80_meet_count === 'number' ? matchedSibling.sport80_meet_count : null;
                          const athleteHref = membershipNum ? `/athlete/${membershipNum}` : (split.lifter_id ? `/athlete/u-${split.lifter_id}` : null);
                          const meetsCount = split.competitionCount || split.competition_count || (split.meets ? split.meets.length : 0);
                          const splitMeets: any[] = split.meets || split.competitions || [];
                          const isSplitMeetsExpanded = expandedSplitMeets[`${item.id}_${sIdx}`] ?? false;

                          return (
                            <div key={sIdx} className="p-3 bg-app-primary dark:bg-white/[0.03] hover:bg-app-surface dark:hover:bg-white/[0.06] border border-app-primary rounded-xl space-y-2 shadow-sm transition">
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="space-y-0.5 min-w-0">
                                  {athleteHref ? (
                                    <Link
                                      href={athleteHref}
                                      target="_blank"
                                      className="text-xs font-bold text-app-primary hover:text-indigo-900 dark:hover:text-indigo-400 hover:underline flex items-center gap-1"
                                      title="View athlete profile on our site"
                                    >
                                      <span className="truncate">{split.newAthleteName || `Person ${sIdx + 1}`}</span>
                                      <ExternalLink className="w-2.5 h-2.5 text-app-tertiary dark:text-app-muted shrink-0" />
                                    </Link>
                                  ) : (
                                    <span className="text-xs font-bold text-app-primary">
                                      {split.newAthleteName || `Person ${sIdx + 1}`}
                                    </span>
                                  )}
                                  <div className="text-[10px] text-app-tertiary dark:text-app-muted truncate" title={[`Person ${sIdx + 1}`, split.club_name, split.wso].filter(Boolean).join(' • ')}>
                                    Person {sIdx + 1}
                                    {split.club_name && split.club_name !== '-' ? ` • ${split.club_name}` : ''}
                                    {split.wso ? ` • ${split.wso}` : ''}
                                  </div>
                                </div>
                                {membershipNum && (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-indigo-50 dark:bg-indigo-950/80 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800/50 shrink-0"
                                    title={`USAW Membership Number: ${membershipNum}`}
                                  >
                                    #{membershipNum}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-app-primary flex-wrap gap-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {splitMeets.length > 0 ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleSplitMeets(`${item.id}_${sIdx}`)}
                                      className="inline-flex items-center gap-1 text-indigo-800 dark:text-indigo-400 hover:text-app-primary dark:hover:text-white font-medium transition cursor-pointer"
                                    >
                                      <span>{meetsCount} Verified</span>
                                      {isSplitMeetsExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                    </button>
                                  ) : (
                                    <span className="text-app-tertiary dark:text-app-muted font-medium">{meetsCount} Verified</span>
                                  )}
                                  {split.live_meet_count !== undefined && split.live_meet_count !== null && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-app-secondary text-app-secondary border border-app-primary">
                                      DB: {split.live_meet_count}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                  {sport80Url && (
                                    <a
                                      href={sport80Url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 flex items-center gap-0.5 text-[10px] font-medium"
                                      title="Official USAW / Sport80 Member Ranking Profile"
                                    >
                                      Sport80{internalId ? ` #${internalId}` : ''}
                                      {sport80MeetCount !== null ? ` (${sport80MeetCount})` : ''}
                                      <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  )}
                                  {split.linked_iwf_url && (
                                    <a
                                      href={split.linked_iwf_url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-emerald-800 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-300 flex items-center gap-0.5 text-[10px] font-medium"
                                      title="Official International Weightlifting Federation (IWF) Bio"
                                    >
                                      IWF #{split.linked_iwf_id} <ExternalLink className="w-2.5 h-2.5" />
                                    </a>
                                  )}
                                </div>
                              </div>

                              {/* Collapsible Meet List for this Person if available in JSON */}
                              {isSplitMeetsExpanded && splitMeets.length > 0 && (
                                <div className="mt-2 pt-2 border-t border-app-primary space-y-1.5 max-h-52 overflow-y-auto pr-1">
                                  {splitMeets.map((m: any, mIdx: number) => {
                                    const mId = typeof m === 'number' || typeof m === 'string'
                                      ? Number(m)
                                      : Number(m?.meet_id ?? m?.meetId ?? m?.id ?? m?.competition_id ?? m?.competitionId ?? m?.db_meet_id);
                                    const mDate = typeof m === 'object' && m !== null
                                      ? (m.date ?? m.meet_date ?? m.meetDate ?? m.competition_date)
                                      : null;
                                    const mName = typeof m === 'object' && m !== null ? m.meet_name : null;
                                    const mUrl = typeof m === 'object' && m !== null ? (m.sport80Url || m.sport80_url || m.meet_url) : null;
                                    const mCategory = typeof m === 'object' && m !== null
                                      ? (m.weight_class ?? m.weightClass ?? m.category ?? m.division ?? '')
                                      : '';
                                    return (
                                      <div key={mIdx} className="text-[10px] text-app-secondary flex items-center justify-between bg-app-primary dark:bg-white/[0.02] p-1.5 rounded border border-app-primary dark:border-white/5 gap-2">
                                        <div className="flex items-center gap-1.5 truncate">
                                          {mId ? (
                                            <Link
                                              href={`/meet/${mId}`}
                                              target="_blank"
                                              className="font-semibold text-sky-800 dark:text-sky-400 hover:underline flex items-center gap-0.5"
                                              title={mName ? `Meet #${mId}: ${mName}` : `Meet #${mId}`}
                                            >
                                              Meet #{mId}{mName ? `: ${mName}` : ''}
                                              <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                            </Link>
                                          ) : (
                                            <span className="font-semibold text-app-tertiary dark:text-app-muted">
                                              {mName || 'Meet (Unspecified ID)'}
                                            </span>
                                          )}
                                          {mDate && <span className="text-app-tertiary dark:text-app-muted">({formatDisplayDate(mDate)})</span>}
                                          {mCategory && <span className="text-app-tertiary dark:text-app-muted text-[9px] shrink-0">• {mCategory}</span>}
                                        </div>
                                        {mUrl && (
                                          <a
                                            href={mUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 flex items-center gap-0.5 text-[9px] font-medium shrink-0"
                                            title="Official Sport80 Meet Results Page"
                                          >
                                            Sport80 Results <ExternalLink className="w-2 h-2" />
                                          </a>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Backend Execution Summary when item is RESOLVED */}
                      {item.status === 'RESOLVED' && ev.execution_summary && (
                        <div className="p-3 bg-sky-50 border border-sky-200 dark:bg-sky-950/20 dark:border-sky-800/40 rounded-xl text-xs space-y-1">
                          <div className="font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-sky-800 dark:text-sky-400" />
                            <span>Execution Completed: {formatEasternDateTime(ev.execution_summary.executed_at)}</span>
                          </div>
                          <div className="text-[11px] text-sky-800 dark:text-sky-200/80">
                            Triaged Meets Reassigned: <strong className="text-app-primary">{ev.execution_summary.triaged_meets_reassigned ?? 0}</strong> • Donor Lifter ID: <strong className="text-app-primary">{ev.execution_summary.donor_lifter_id ?? ev.anchor_lifter_id ?? '-'}</strong>
                          </div>
                        </div>
                      )}

                      {/* Unassigned Scorecards Diagnostic & In-Line Triage Box */}
                      {unidentifiedMeets.length > 0 && (
                        <div className="p-3.5 bg-amber-500/[0.03] border border-amber-500/25 rounded-xl space-y-2.5">
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-xs text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                                  <AlertTriangle className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
                                  Competitions Flagged for Review ({unidentifiedMeets.length} Historical Competitions)
                                </span>
                                {hasUnsavedAssignments && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30 animate-pulse">
                                    Unsaved Reassignments
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-app-secondary mt-1 max-w-2xl leading-relaxed">
                                These competitions in the live database could not be linked to a membership number. Review each competition's current attribution below and select a candidate if reassignment is needed.
                              </p>
                            </div>

                            {hasUnsavedAssignments && (
                              <button
                                type="button"
                                disabled={isActing}
                                onClick={() => handleSavePlan(item)}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 text-white transition flex items-center gap-1.5 shadow"
                              >
                                {isActing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                                <span>Save Assigned Meets</span>
                              </button>
                            )}
                          </div>

                          {/* Unassigned Meets List */}
                          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                            {sortedContestedMeets.map((un: any, uIdx: number) => {
                              const meetId = un.meet_id || un.id;
                              const isCandidateHolder = typeof un.current_person_index === 'number';
                              const dbHolderIdx = isCandidateHolder ? un.current_person_index : null;
                              const dbHolderPerson = typeof dbHolderIdx === 'number' ? splitsList[dbHolderIdx] : null;
                              const dbHolderMembership = un.current_membership_number || dbHolderPerson?.membershipNumber || dbHolderPerson?.membership_number;
                              const assignedVal = itemAssignments[meetId] !== undefined
                                ? itemAssignments[meetId]
                                : (un.assigned_to !== undefined && un.assigned_to !== null ? un.assigned_to : (isCandidateHolder ? dbHolderIdx : (un.external_holder ? 'external' : '')));

                              return (
                                <div
                                  key={uIdx}
                                  className="p-3 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-amber-500/20 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                                >
                                  {/* Left Column: Meet Title, Date, Category, Provenance & Verification Links */}
                                  <div className="space-y-1 flex-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <Link
                                        href={`/meet/${meetId}`}
                                        target="_blank"
                                        className="font-bold text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 hover:underline flex items-center gap-1"
                                        title="View internal meet results"
                                      >
                                        <span>Meet #{meetId}{un.meet_name ? `: ${un.meet_name}` : ''}</span>
                                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                      </Link>
                                      <span className="text-app-tertiary dark:text-app-muted font-normal">({formatDisplayDate(un.date)})</span>
                                      <span className="text-app-secondary font-medium">• {un.age_category || ''} {un.weight_class || ''}</span>
                                    </div>

                                    <div className="flex items-center gap-2.5 text-[10px] text-app-tertiary dark:text-app-muted flex-wrap">
                                      {un.club_name && (
                                        <span>Club: <strong className="text-app-primary font-medium">{un.club_name}</strong></span>
                                      )}
                                      {un.wso && (
                                        <span>WSO: <strong className="text-app-primary font-medium">{un.wso}</strong></span>
                                      )}
                                      {(un.club_name || un.wso) && (un.meet_url || un.sport80Url) && <span>•</span>}
                                      {un.meet_url && (
                                        <a
                                          href={un.meet_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-0.5 font-medium hover:underline"
                                          title="Official Sport80 Meet Results Page"
                                        >
                                          Sport80 Meet Results <ExternalLink className="w-2.5 h-2.5" />
                                        </a>
                                      )}
                                      {un.sport80Url && (
                                        <a
                                          href={un.sport80Url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-0.5 font-medium hover:underline"
                                          title="Official Sport80 Rankings search query for this competition date and weight category. In the published ranking export, this result lacked an explicit USA Weightlifting membership number."
                                        >
                                          Sport80 Rankings Query <ExternalLink className="w-2.5 h-2.5" />
                                        </a>
                                      )}
                                    </div>
                                  </div>

                                  {/* Right Column: Database Attribution & Action Dropdown */}
                                  <div className="flex items-center gap-2 shrink-0 justify-end flex-wrap pt-2 md:pt-0 border-t md:border-t-0 border-app-primary">
                                    {isCandidateHolder ? (
                                      <span className="px-2 py-1 rounded text-[10px] font-medium bg-app-tertiary border border-app-primary text-app-primary shrink-0" title="Profile currently holding this competition result in the live database table (usaw_meet_results)">
                                        Currently in Live Database: Person {un.current_person_index + 1} {dbHolderMembership ? `(#${dbHolderMembership})` : ''}
                                      </span>
                                    ) : un.external_holder ? (
                                      <Link
                                        href={un.external_holder.membership_number ? `/athlete/${un.external_holder.membership_number}` : `/athlete/u-${un.external_holder.internal_id}`}
                                        target="_blank"
                                        className="px-2 py-1 rounded text-[10px] font-medium bg-purple-50 dark:bg-purple-950/80 border border-purple-300 dark:border-purple-800 text-purple-800 dark:text-purple-300 hover:text-app-primary dark:hover:text-white hover:border-purple-600 transition shrink-0 flex items-center gap-1"
                                        title="Currently assigned in the live database to an external athlete profile outside this candidate pool"
                                      >
                                        <span>Currently in Live Database: External Profile (#{un.external_holder.membership_number || un.external_holder.internal_id})</span>
                                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                      </Link>
                                    ) : (
                                      <span className="px-2 py-1 rounded text-[10px] font-medium bg-app-tertiary border border-app-primary text-app-tertiary dark:text-app-muted shrink-0" title="Not attributed to any athlete record in usaw_meet_results">
                                        Currently in Live Database: Unassigned
                                      </span>
                                    )}

                                    {/* Assignment Select */}
                                    {item.status === 'PENDING' ? (
                                      <select
                                        value={assignedVal}
                                        onChange={(e) => handleAssignMeet(item.id, meetId, e.target.value)}
                                        className="px-2.5 py-1 bg-app-secondary border border-app-primary text-app-primary rounded text-[11px] focus:outline-none focus:border-indigo-500 shrink-0 font-medium"
                                      >
                                        {un.external_holder && (
                                          <option value="external">
                                            Retain on External Profile #{un.external_holder.membership_number || un.external_holder.internal_id} [In Live Database]
                                          </option>
                                        )}
                                        {splitsList.map((sp: any, spIdx: number) => {
                                          const spMembership = sp.membershipNumber || sp.membership_number || sp.internal_id || spIdx + 1;
                                          const isCurrent = spIdx === un.current_person_index;
                                          return (
                                            <option key={spIdx} value={spIdx}>
                                              {isCurrent
                                                ? `Person ${spIdx + 1} (#${spMembership}) [In Live Database]`
                                                : `Assign to Person ${spIdx + 1} (#${spMembership})`}
                                            </option>
                                          );
                                        })}
                                      </select>
                                    ) : (
                                      <span className="px-2.5 py-1 rounded text-[10px] font-semibold bg-indigo-50 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800 shrink-0">
                                        {assignedVal === 'external'
                                          ? `Retained: Profile #${un.external_holder?.membership_number || 'External'}`
                                          : Number(assignedVal) !== un.current_person_index
                                            ? `Reassigned: Person ${Number(assignedVal) + 1}`
                                            : `Retained: Person ${(un.current_person_index ?? 0) + 1}`}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* End-of-Workflow Action Bar */}
                      {item.status === 'PENDING' && (
                        <div className="pt-3 border-t border-app-primary flex items-center justify-between gap-3 flex-wrap bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 p-3 rounded-xl">
                          <div className="text-xs text-app-secondary">
                            {hasUnsavedAssignments ? (
                              <span className="text-amber-800 dark:text-amber-400 font-medium flex items-center gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400 shrink-0" />
                                You have unsaved scorecard reassignments.
                              </span>
                            ) : (
                              <span>Review complete. Apply scorecard attribution to live database:</span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            {hasUnsavedAssignments && (
                              <button
                                type="button"
                                disabled={isActing}
                                onClick={() => handleSavePlan(item)}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-50"
                                title="Save reassignments to the plan without finalizing approval"
                              >
                                {isActing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                <span>Save Draft Changes</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                const updatedEv = buildUpdatedEvidenceForSplit(item);
                                handleResolve(item.id, 'APPROVED', undefined, updatedEv);
                              }}
                              disabled={isActing}
                              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-50"
                              title="Executes the scorecard reassignments in the database and triggers athlete profile rebuilds"
                            >
                              {isActing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                              <span>Approve Scorecard Attribution</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleResolve(item.id, 'REJECTED')}
                              disabled={isActing}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium border border-app-primary bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-rose-900 dark:hover:text-rose-400 transition flex items-center gap-1.5 disabled:opacity-50"
                              title="Declines the proposal and leaves all meet results untouched in the database"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject (Leave Database Unchanged)</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 2. Stream: Single-Profile OWLCMS / IWF Name Typo OR USAW Profile Consolidation */}
                {['name_change_merge', 'duplicate_profile', 'data_hygiene_typo'].includes(item.category) && (() => {
                  const isSingleProfileTypo =
                    item.category === 'data_hygiene_typo' &&
                    (item.primary_entity_type === 'owlcms_lifters' ||
                      item.primary_entity_type === 'iwf_lifters');

                  if (isSingleProfileTypo) {
                    const isOwlcms = item.primary_entity_type === 'owlcms_lifters';
                    const platformLabel = isOwlcms ? 'OWLCMS' : 'IWF';
                    const profileHref = isOwlcms
                      ? `/athlete/owlcms/${item.primary_entity_id}`
                      : `/athlete/iwf/${item.primary_entity_id}`;
                    const currentName = String(ev.current_name || 'Unknown');
                    const draft = singleTypoDraftMap[item.id] ?? {
                      proposedCanonicalName: String(ev.proposed_canonical_name || ''),
                      suppressOriginalName:
                        ev.suppress_original_name !== undefined
                          ? Boolean(ev.suppress_original_name)
                          : true,
                    };

                    return (
                      <div className="space-y-3">
                        <div className="p-3.5 rounded-xl bg-amber-500/[0.06] border border-amber-500/25 space-y-3 text-xs">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px]">
                                {platformLabel} Single-Profile Typo Correction
                              </span>
                              <span className="font-mono text-[11px] text-app-tertiary dark:text-app-muted">
                                {item.primary_entity_type} #{item.primary_entity_id}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setReviewNameEditorTarget({
                                    source: isOwlcms ? 'owlcms' : 'iwf',
                                    entityId: String(item.primary_entity_id),
                                    currentDisplayName: currentName,
                                    defaultReason: `Review card ${item.id}`,
                                    reviewId: item.id,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px] transition cursor-pointer"
                              >
                                <span>Edit Name &amp; Former Names</span>
                              </button>
                              <Link
                                href={profileHref}
                                target="_blank"
                                className="inline-flex items-center gap-1 text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 font-medium"
                              >
                                <span>OWLanalytics Athlete Profile</span>
                                <ExternalLink className="w-3 h-3" />
                              </Link>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="p-2.5 rounded-lg bg-app-secondary border border-app-primary">
                              <div className="text-[10px] uppercase tracking-wider text-app-tertiary dark:text-app-muted font-semibold">
                                Current Profile Name
                              </div>
                              <div className="text-sm font-bold text-app-primary mt-0.5">
                                {currentName}
                              </div>
                            </div>

                            <div className="p-2.5 rounded-lg bg-app-secondary border border-app-primary space-y-1">
                              <label className="block text-[10px] uppercase tracking-wider text-app-tertiary dark:text-app-muted font-semibold">
                                Proposed Canonical Display Name
                              </label>
                              <input
                                type="text"
                                value={draft.proposedCanonicalName}
                                disabled={item.status !== 'PENDING' || isActing}
                                onChange={(e) =>
                                  setSingleTypoDraftMap((prev) => ({
                                    ...prev,
                                    [item.id]: {
                                      ...draft,
                                      proposedCanonicalName: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="Enter canonical display name..."
                                className="w-full px-2.5 py-1.5 rounded-lg bg-app-primary border border-app-secondary text-xs text-app-primary focus:outline-none focus:border-indigo-500 disabled:opacity-60"
                              />
                            </div>
                          </div>

                          <label className="flex items-center gap-2 text-xs text-app-primary cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.suppressOriginalName}
                              disabled={item.status !== 'PENDING' || isActing}
                              onChange={(e) =>
                                setSingleTypoDraftMap((prev) => ({
                                  ...prev,
                                  [item.id]: {
                                    ...draft,
                                    suppressOriginalName: e.target.checked,
                                  },
                                }))
                              }
                              className="rounded border-app-secondary text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500"
                            />
                            <span>
                              Hide original misspelled name (<strong>{currentName}</strong>) from &ldquo;Also competed as&rdquo;
                            </span>
                          </label>

                          <p className="text-[11px] text-app-tertiary dark:text-app-muted">
                            Approving executes <code className="text-app-secondary">resolve_name_typo_review</code> to apply the canonical display name across this profile/cluster and queue an automatic shard rebuild. Rejecting marks the item verified with no change.
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const titleMatch = item.title?.match(/(?:Name Change|Data Hygiene Correction):\s*"([^"]+)"\s*[↔→]\s*"([^"]+)"\s*(?:\(Member\s*#(\d+)\))?/)
                    || item.title?.match(/Duplicate Profile Records:\s*(.+?)\s*\(Member\s*#(\d+)\)/);
                  const isDuplicate = item.category === 'duplicate_profile';
                  const isTypo = item.category === 'data_hygiene_typo';
                  const isNameChange = item.category === 'name_change_merge';

                  const rawPrimaryName = ev.primary_name || ev.former_name || titleMatch?.[1];
                  const rawCandidateName = ev.candidate_name || ev.canonical_name || (titleMatch?.[2] ?? titleMatch?.[1]);
                  const primaryName = effSecLifter.athlete_name || (isUsawSwapped ? rawCandidateName : rawPrimaryName);
                  const candidateName = effPriLifter.athlete_name || (isUsawSwapped ? rawPrimaryName : rawCandidateName);
                  const membershipNum = ev.membership_number || (titleMatch?.[3] ?? titleMatch?.[2]);
                  const sport80Id = effPriLifter.internal_id || effSecLifter.internal_id || ev.internal_ids?.[0] || ev.internal_ids?.[1];

                  const secLifter = effSecLifter;
                  const priLifter = effPriLifter;
                  const secId = effSecId;
                  const priId = effPriId;
                  const secMember = secLifter.membership_number || null;
                  const priMember = priLifter.membership_number || null;
                  const secSport80 = secLifter.internal_id || null;
                  const priSport80 = priLifter.internal_id || null;
                  const hasSharedMembership = Boolean(secMember && priMember && String(secMember) === String(priMember));
                  const secHref = hasSharedMembership
                    ? `/athlete/u-${secId}`
                    : (secMember ? `/athlete/${secMember}` : `/athlete/u-${secId}`);
                  const priHref = hasSharedMembership
                    ? `/athlete/u-${priId}`
                    : (priMember ? `/athlete/${priMember}` : `/athlete/u-${priId}`);
                  const secAffil = [secLifter.wso, secLifter.club_name].filter(Boolean).join(' • ') || '—';
                  const priAffil = [priLifter.wso, priLifter.club_name].filter(Boolean).join(' • ') || '—';

                  const demoComp = ev.demographic_comparison || {};
                  const hasBirthYearConflict = Boolean(
                    demoComp.birth_year_conflict ??
                    (secLifter.birth_year && priLifter.birth_year && String(secLifter.birth_year) !== String(priLifter.birth_year))
                  );
                  const hasGenderConflict = Boolean(
                    demoComp.gender_conflict ??
                    (secLifter.gender && priLifter.gender && String(secLifter.gender).toLowerCase() !== String(priLifter.gender).toLowerCase())
                  );
                  const hasWsoConflict = Boolean(
                    demoComp.wso_conflict ??
                    (secLifter.wso && priLifter.wso && String(secLifter.wso).trim().toLowerCase() !== String(priLifter.wso).trim().toLowerCase())
                  );

                  const athleteHref = membershipNum
                    ? `/athlete/${membershipNum}`
                    : (ev.internal_ids?.[0] ? `/athlete/u-${ev.internal_ids[0]}` : `/athlete/u-${item.primary_entity_id}`);

                  return (
                    <div className="space-y-3">
                      {/* Distinct Sport80 ID Collision Warning Banner */}
                      {isDistinctSport80Collision && (
                        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs space-y-2.5">
                          <div className="flex items-start gap-2.5">
                            <AlertTriangle className="w-4 h-4 text-rose-800 dark:text-rose-400 shrink-0 mt-0.5" />
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-rose-700 dark:text-rose-200">
                                  Distinct Sport80 IDs Detected — Potential Membership Number Collision
                                </span>
                                {hasBirthYearConflict && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-700 dark:text-rose-200 border border-rose-500/40">
                                    Birth Year Conflict
                                  </span>
                                )}
                                {hasGenderConflict && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-700 dark:text-rose-200 border border-rose-500/40">
                                    Gender Conflict
                                  </span>
                                )}
                                {hasWsoConflict && (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-800 dark:text-amber-200 border border-amber-500/40">
                                    WSO Conflict
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-rose-800/90 dark:text-rose-200/90 leading-relaxed">
                                {ev.collision_warning ||
                                  `These rows have distinct Sport80 member IDs (${secSport80 ?? 'Unknown'} vs ${priSport80 ?? 'Unknown'}). They may represent two different athletes sharing USAW Member #${membershipNum ?? 'Unknown'}. Inspect both Sport80 profiles before consolidating.`}
                              </p>
                            </div>
                          </div>
                          {item.status === 'PENDING' && (
                            <label className="flex items-start gap-2 pt-2 border-t border-rose-500/25 text-[11px] text-rose-900 dark:text-rose-100 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={isCollisionAcked}
                                onChange={(e) =>
                                  setCollisionAckMap((prev) => ({
                                    ...prev,
                                    [item.id]: e.target.checked,
                                  }))
                                }
                                className="mt-0.5 rounded border-rose-400 bg-app-secondary dark:bg-slate-900 text-amber-800 dark:text-amber-500 focus:ring-0"
                              />
                              <span>
                                I have verified both Sport80 profiles and confirm these rows represent the same athlete (unlock Approve Consolidation).
                              </span>
                            </label>
                          )}
                        </div>
                      )}

                      {/* Sport80 Verification Panel (for Bucket B verified/held duplicate_profile tickets) */}
                      {isDuplicate && ev.sport80_verification && (() => {
                        const s80v = ev.sport80_verification;
                        const s80Status = String(s80v.status || 'UNKNOWN');
                        const unmatchedSurvivor: any[] = Array.isArray(s80v.unmatched_survivor_results) ? s80v.unmatched_survivor_results : [];
                        const unmatchedDonor: any[] = Array.isArray(s80v.unmatched_donor_results) ? s80v.unmatched_donor_results : [];
                        const isHeld = s80v.eligibleToMerge === false || ['UNMATCHED_SCORECARDS', 'MISSING_INTERNAL_ID', 'SCRAPE_ERROR'].includes(s80Status);
                        const formatResultItem = (r: any) => {
                          if (typeof r === 'string' || typeof r === 'number') return String(r);
                          return [r.date, r.meet_name || (r.meet_id ? `Meet #${r.meet_id}` : null), r.weight_class, r.total != null ? `Total: ${r.total}` : null]
                            .filter(Boolean)
                            .join(' • ') || JSON.stringify(r);
                        };
                        return (
                          <div className={`p-3 rounded-xl border text-xs space-y-2 ${isHeld ? 'bg-amber-500/10 border-amber-500/40' : 'bg-emerald-500/10 border-emerald-500/30'}`}>
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${isHeld ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/40' : 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border-emerald-500/40'}`}>
                                  Sport80 Verification: {s80Status}
                                </span>
                                {(s80v.survivor_checked != null || s80v.donor_checked != null) && (
                                  <span className="text-[11px] font-mono text-app-secondary">
                                    Survivor: {s80v.survivor_matched ?? 0}/{s80v.survivor_checked ?? 0} • Donor: {s80v.donor_matched_direct ?? 0}/{s80v.donor_checked ?? 0}
                                  </span>
                                )}
                              </div>
                              {s80v.member_url && (
                                <a href={s80v.member_url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-sky-800 dark:text-sky-400 hover:underline inline-flex items-center gap-1">
                                  <span>Verified Sport80 Page</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            {s80v.reason && (
                              <p className="text-[11px] text-app-secondary">{s80v.reason}</p>
                            )}
                            {(unmatchedSurvivor.length > 0 || unmatchedDonor.length > 0) && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                {unmatchedSurvivor.length > 0 && (
                                  <div className="p-2 rounded-lg bg-app-primary dark:bg-black/20 border border-app-primary dark:border-white/10 space-y-1">
                                    <div className="text-[10px] font-semibold uppercase text-amber-800 dark:text-amber-300">
                                      Unmatched on Primary ({unmatchedSurvivor.length})
                                    </div>
                                    {unmatchedSurvivor.map((r, i) => (
                                      <div key={i} className="text-[11px] font-mono text-app-secondary truncate" title={formatResultItem(r)}>
                                        • {formatResultItem(r)}
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {unmatchedDonor.length > 0 && (
                                  <div className="p-2 rounded-lg bg-app-primary dark:bg-black/20 border border-app-primary dark:border-white/10 space-y-1">
                                    <div className="text-[10px] font-semibold uppercase text-amber-800 dark:text-amber-300">
                                      Unmatched on Secondary ({unmatchedDonor.length})
                                    </div>
                                    {unmatchedDonor.map((r, i) => (
                                      <div key={i} className="text-[11px] font-mono text-app-secondary truncate" title={formatResultItem(r)}>
                                        • {formatResultItem(r)}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Unified Athlete Identity Bar */}
                      <div className="p-2.5 px-3 bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 rounded-xl flex items-center gap-2.5 flex-wrap">
                        <span className="text-[11px] font-medium text-app-tertiary dark:text-app-muted mr-0.5">Verification:</span>
                        <Link
                          href={athleteHref}
                          target="_blank"
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 border border-indigo-200 text-indigo-700 hover:text-indigo-900 hover:border-indigo-400 dark:bg-indigo-950/80 dark:border-indigo-700/60 dark:text-indigo-300 dark:hover:text-indigo-200 dark:hover:border-indigo-600 transition flex items-center gap-1.5"
                          title={
                            hasSharedMembership
                              ? `Shared membership URL (/athlete/${membershipNum}) is currently contested between Lifter ID ${secId} and Lifter ID ${priId}. Use each row's Lifter ID profile link below to inspect them separately.`
                              : 'View athlete profile on OWLanalytics'
                          }
                        >
                          <span>OWLanalytics Athlete Profile</span>
                          <ExternalLink className="w-3 h-3 text-indigo-800 dark:text-indigo-400" />
                        </Link>
                        {hasSharedMembership && membershipNum && (
                          <span
                            className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                            title={`Both Lifter ID ${secId} and Lifter ID ${priId} currently carry Member #${membershipNum}, so /athlete/${membershipNum} reflects only one row. Use the per-row Lifter ID links below to view each profile unambiguously.`}
                          >
                            /athlete/{membershipNum} is contested — inspect per-row Lifter ID links below
                          </span>
                        )}
                        {sport80Id && (
                          <a
                            href={`https://usaweightlifting.sport80.com/public/rankings/member/${sport80Id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-50 border border-sky-200 text-sky-700 hover:text-sky-900 hover:border-sky-400 dark:bg-sky-950/80 dark:border-sky-800/60 dark:text-sky-300 dark:hover:text-sky-200 dark:hover:border-sky-700 transition flex items-center gap-1.5"
                            title="Official USAW / Sport80 Member Ranking Profile"
                          >
                            <span>Official Sport80 Member Profile (Sport80 ID {sport80Id})</span>
                            <ExternalLink className="w-3 h-3 text-sky-800 dark:text-sky-400" />
                          </a>
                        )}
                      </div>

                      {/* Timeline Provenance Banner (Exclusive to Authentic Name Changes) */}
                      {isNameChange && ev.timeline && (
                        <div className="p-2.5 px-3 bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800/50 rounded-xl flex items-center justify-between gap-3 text-xs text-emerald-800 dark:text-emerald-200 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Calendar className="w-3.5 h-3.5 text-emerald-800 dark:text-emerald-400 shrink-0" />
                            <span>
                              <strong>Historical Competition Span:</strong>{' '}
                              {ev.timeline.start_year}{ev.timeline.end_year !== ev.timeline.start_year ? `–${ev.timeline.end_year}` : ''}
                              {ev.timeline.first_seen && ev.timeline.last_seen && (
                                <span className="text-emerald-700 dark:text-emerald-300/80 text-[11px] ml-1">
                                  ({formatDisplayDate(ev.timeline.first_seen)} to {formatDisplayDate(ev.timeline.last_seen)})
                                </span>
                              )}
                            </span>
                          </div>
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-900/60 dark:text-emerald-300 dark:border-emerald-700/50">
                            {ev.timeline.meet_count} Competitions as &ldquo;{primaryName}&rdquo;
                          </span>
                        </div>
                      )}

                      {/* Name Transition / Profile Comparison */}
                      <div className="p-3 bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 rounded-xl grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-stretch gap-3">
                            <div className={`p-3 rounded-lg border space-y-2 text-left ${isTypo ? 'bg-rose-50 border-rose-200 dark:bg-rose-950/20 dark:border-rose-800/40' : 'bg-app-primary border-app-primary'
                              }`}>
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className={`text-[10px] uppercase tracking-wider font-semibold ${isTypo ? 'text-rose-800 dark:text-rose-400' : isDuplicate ? 'text-sky-800 dark:text-sky-400' : 'text-app-tertiary'
                                  }`}>
                                  {isDuplicate ? 'Secondary Row (usaw_lifters)' : isTypo ? 'Corrupted Name (usaw_lifters)' : 'Historical Name (usaw_lifters)'}
                                </span>
                                <span className="text-[10px] font-mono text-app-tertiary dark:text-app-muted">
                                  Lifter ID {secId}{secMember ? ` • USAW Member #${secMember}` : ' • No USAW Member #'}
                                </span>
                              </div>
                              <div className={`text-sm font-bold ${isTypo ? 'text-rose-700 dark:text-rose-200 font-mono text-xs' : 'text-app-primary'}`}>
                                {primaryName}
                              </div>
                              <div className="grid grid-cols-3 gap-2 text-[11px] text-app-secondary">
                                <div>
                                  <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Birth Year</span>
                                  <span className="font-mono">{secLifter.birth_year || '—'}</span>
                                </div>
                                <div>
                                  <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Gender</span>
                                  <span>{secLifter.gender || '—'}</span>
                                </div>
                                <div>
                                  <span className="text-app-tertiary dark:text-app-muted block text-[10px]">WSO / Club</span>
                                  <span className="truncate block" title={secAffil}>{secAffil}</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-3 pt-0.5 text-[11px] flex-wrap">
                                <Link
                                  href={secHref}
                                  target="_blank"
                                  className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-1"
                                  title={hasSharedMembership ? `Opens unambiguous internal profile for Lifter ID ${secId} (/athlete/u-${secId})` : 'View athlete profile on OWLanalytics'}
                                >
                                  <span>{hasSharedMembership ? `OWLanalytics Profile (Lifter #${secId})` : 'OWLanalytics Profile'}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </Link>
                                {secSport80 && (
                                  <a
                                    href={`https://usaweightlifting.sport80.com/public/rankings/member/${secSport80}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-1"
                                  >
                                    <span>Sport80 Profile (Sport80 ID {secSport80})</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-col items-center justify-center text-center px-1 gap-1.5">
                              <ArrowRight className={`w-4 h-4 ${isDuplicate ? 'text-sky-800 dark:text-sky-400' : isTypo ? 'text-rose-800 dark:text-rose-400' : 'text-emerald-800 dark:text-emerald-400'
                                } hidden sm:block`} />
                              <span className={`text-[10px] ${isDuplicate ? 'text-sky-800 dark:text-sky-400/80' : isTypo ? 'text-rose-800 dark:text-rose-400/80' : 'text-emerald-800 dark:text-emerald-400/80'
                                } font-medium`}>
                                {isDuplicate ? 'Consolidate to' : isTypo ? 'Sanitize to' : 'Updated to'}
                              </span>
                              {item.status === 'PENDING' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUsawSwapMap((prev) => ({ ...prev, [item.id]: !isUsawSwapped }));
                                    setUsawDupSelections((prev) => ({ ...prev, [item.id]: [] }));
                                  }}
                                  className="px-2 py-1 rounded-md text-[10px] font-semibold bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-app-primary border border-app-primary transition inline-flex items-center gap-1 cursor-pointer"
                                  title="Reverse consolidation direction (choose which Lifter ID survives as Primary)"
                                >
                                  <Repeat className="w-3 h-3" />
                                  <span>Swap</span>
                                </button>
                              )}
                            </div>

                            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-800/40 space-y-2 text-left">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-[10px] text-emerald-800 dark:text-emerald-400 uppercase tracking-wider font-semibold">
                                  {isDuplicate ? 'Primary Profile (usaw_lifters)' : isTypo ? 'Verified Name (usaw_lifters)' : 'Updated Name (usaw_lifters)'}
                                </span>
                                <span className="text-[10px] font-mono text-app-tertiary dark:text-app-muted">
                                  Lifter ID {priId}{priMember ? ` • USAW Member #${priMember}` : ' • No USAW Member #'}
                                </span>
                              </div>
                              <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                                {candidateName}
                              </div>
                              <div className="grid grid-cols-3 gap-2 text-[11px] text-app-secondary">
                                <div>
                                  <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Birth Year</span>
                                  <span className="font-mono">{priLifter.birth_year || '—'}</span>
                                </div>
                                <div>
                                  <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Gender</span>
                                  <span>{priLifter.gender || '—'}</span>
                                </div>
                                <div>
                                  <span className="text-app-tertiary dark:text-app-muted block text-[10px]">WSO / Club</span>
                                  <span className="truncate block" title={priAffil}>{priAffil}</span>
                                </div>
                              </div>
                              <div className="flex items-center gap-3 pt-0.5 text-[11px] flex-wrap">
                                <Link
                                  href={priHref}
                                  target="_blank"
                                  className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-1"
                                  title={hasSharedMembership ? `Opens unambiguous internal profile for Lifter ID ${priId} (/athlete/u-${priId})` : 'View athlete profile on OWLanalytics'}
                                >
                                  <span>{hasSharedMembership ? `OWLanalytics Profile (Lifter #${priId})` : 'OWLanalytics Profile'}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </Link>
                                {priSport80 && (
                                  <a
                                    href={`https://usaweightlifting.sport80.com/public/rankings/member/${priSport80}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-1"
                                  >
                                    <span>Sport80 Profile (Sport80 ID {priSport80})</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>

                      {/* Granular Meet Results Comparison & Selective Move (Duplicate Profile Records) */}
                      {isDuplicate && item.status === 'PENDING' && (() => {
                        const secondaryResults: any[] = effSecResults;
                        const primaryResults: any[] = effPriResults;
                        const selectedUsawIds = usawDupSelections[item.id] || [];
                        const secLifterInfo = effSecLifter;
                        const priLifterInfo = effPriLifter;
                        const secResName = secLifterInfo.athlete_name || primaryName || 'Secondary Profile';
                        const priResName = priLifterInfo.athlete_name || candidateName || 'Primary Profile';
                        const secResId = effSecId;
                        const priResId = effPriId;
                        const secResMember = secLifterInfo.membership_number || null;
                        const priResMember = priLifterInfo.membership_number || ev.membership_number || null;
                        const secIdDetails = `Lifter ID ${secResId}${secResMember ? ` • USAW Member #${secResMember}` : ''}`;
                        const priIdDetails = `Lifter ID ${priResId}${priResMember ? ` • USAW Member #${priResMember}` : ''}`;
                        const priTargetShort = priResMember
                          ? `${priResName} (Lifter #${priResId} • USAW Member #${priResMember})`
                          : `${priResName} (Lifter ID ${priResId})`;
                        const toggleUsawResult = (resultId: number) => {
                          setUsawDupSelections((prev) => {
                            const current = prev[item.id] || [];
                            const next = current.includes(resultId)
                              ? current.filter((id) => id !== resultId)
                              : [...current, resultId];
                            return { ...prev, [item.id]: next };
                          });
                        };

                        return (
                          <div className="space-y-3">
                            {secondaryResults.length > 0 && (
                              <div className="p-3 rounded-xl bg-app-tertiary border border-app-primary space-y-2">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-[11px] font-semibold text-app-primary">
                                    Meet Results on Secondary Profile — {secResName} ({secIdDetails}) ({secondaryResults.length} total) — select results to move to {priTargetShort}:
                                  </span>
                                  <div className="flex items-center gap-2 text-[10px]">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setUsawDupSelections((prev) => ({
                                          ...prev,
                                          [item.id]: secondaryResults.map((r: any) => Number(r.result_id)),
                                        }))
                                      }
                                      className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 cursor-pointer"
                                    >
                                      Select All
                                    </button>
                                    <span className="text-app-tertiary dark:text-app-muted">•</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setUsawDupSelections((prev) => ({ ...prev, [item.id]: [] }))
                                      }
                                      className="text-app-tertiary dark:text-app-muted hover:text-app-primary cursor-pointer"
                                    >
                                      Clear
                                    </button>
                                  </div>
                                </div>
                                <div className="max-h-52 overflow-y-auto divide-y divide-[color:var(--border-primary)] dark:divide-white/5 rounded-lg border border-app-primary dark:border-white/5 bg-app-primary dark:bg-black/20">
                                  {secondaryResults.map((r: any) => {
                                    const rid = Number(r.result_id);
                                    const checked = selectedUsawIds.includes(rid);
                                    const isDuplicateOfPrimary = primaryResults.some(
                                      (pr: any) =>
                                        pr.meet_id === r.meet_id &&
                                        String(pr.weight_class || '') === String(r.weight_class || '')
                                    );
                                    return (
                                      <label
                                        key={rid}
                                        className={`flex items-center justify-between gap-3 px-2.5 py-1.5 text-[11px] cursor-pointer hover:bg-app-surface dark:hover:bg-white/[0.04] ${
                                          checked ? 'bg-purple-500/10' : ''
                                        }`}
                                      >
                                        <span className="flex items-center gap-2 min-w-0">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() => toggleUsawResult(rid)}
                                            className="rounded border-app-primary dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-purple-800 dark:text-purple-500 focus:ring-0"
                                          />
                                          <span className="font-mono text-app-tertiary dark:text-app-muted shrink-0">{r.date || '—'}</span>
                                          <span className="text-app-primary truncate" title={r.meet_name || `Meet #${r.meet_id}`}>
                                            {r.meet_name || `Meet #${r.meet_id}`}
                                          </span>
                                          {isDuplicateOfPrimary && (
                                            <span
                                              className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 shrink-0"
                                              title="This meet result already exists on the primary profile and will be deduplicated (removed) when moved or consolidated."
                                            >
                                              Duplicate of Primary
                                            </span>
                                          )}
                                        </span>
                                        <span className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-app-secondary">
                                          <span>{r.weight_class || '—'}</span>
                                          <span>Total: {r.total ?? '—'}</span>
                                          {r.wso && <span className="text-sky-800 dark:text-sky-300/80">{r.wso}</span>}
                                          {r.club_name && <span className="text-app-tertiary dark:text-app-muted truncate max-w-[140px]">{r.club_name}</span>}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {primaryResults.length > 0 && (
                              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-300 dark:border-emerald-800/40 space-y-2">
                                <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 block">
                                  Existing Meet Results on Primary Profile — {priResName} ({priIdDetails}) ({primaryResults.length} total):
                                </span>
                                <div className="max-h-44 overflow-y-auto divide-y divide-[color:var(--border-primary)] dark:divide-white/5 rounded-lg border border-app-primary dark:border-white/5 bg-app-primary dark:bg-black/20">
                                  {primaryResults.map((r: any) => (
                                    <div key={r.result_id} className="flex items-center justify-between gap-3 px-2.5 py-1.5 text-[11px]">
                                      <span className="flex items-center gap-2 min-w-0">
                                        <span className="font-mono text-app-tertiary dark:text-app-muted shrink-0">{r.date || '—'}</span>
                                        <span className="text-app-primary truncate" title={r.meet_name || `Meet #${r.meet_id}`}>
                                          {r.meet_name || `Meet #${r.meet_id}`}
                                        </span>
                                      </span>
                                      <span className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-app-secondary">
                                        <span>{r.weight_class || '—'}</span>
                                        <span>Total: {r.total ?? '—'}</span>
                                        {r.wso && <span className="text-emerald-800 dark:text-emerald-300/80">{r.wso}</span>}
                                        {r.club_name && <span className="text-app-tertiary dark:text-app-muted truncate max-w-[140px]">{r.club_name}</span>}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Former Name Profile Display Toggle (Strictly for Authentic Name Changes) */}
                      {isNameChange && (
                        <div className="p-3 bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 rounded-xl flex items-center justify-between gap-4">
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              id={`fn-toggle-${item.id}`}
                              checked={getFormerNameDisplay(item)}
                              onChange={(e) => setFormerNameDisplayMap(prev => ({ ...prev, [item.id]: e.target.checked }))}
                              className="mt-0.5 rounded border-app-primary bg-app-secondary text-indigo-800 dark:text-indigo-500 focus:ring-indigo-500/20"
                            />
                            <label htmlFor={`fn-toggle-${item.id}`} className="text-xs text-app-secondary cursor-pointer select-none">
                              <span className="font-semibold text-app-primary">Display former name notice on public profile</span>
                              <p className="text-[11px] text-app-tertiary dark:text-app-muted mt-0.5">
                                Displays &ldquo;Formerly competed as {primaryName}&rdquo; on the athlete page and enables redirect from former name. Suppressed automatically for duplicate records and typos.
                              </p>
                            </label>
                          </div>
                          {item.status === 'APPROVED' && (
                            <button
                              onClick={() => handleUpdateFormerNameDisplay(item.id, getFormerNameDisplay(item))}
                              disabled={actionInProgress === item.id}
                              className="flex-shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 dark:bg-indigo-600/20 dark:hover:bg-indigo-600/30 dark:text-indigo-300 dark:border-indigo-500/30 transition flex items-center gap-1.5"
                              title="Save this display preference for the public athlete profile"
                            >
                              <Save className="w-3.5 h-3.5" />
                              <span>Save Preference</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 3. Stream: cross_federation */}
                {item.category === 'cross_federation' && (() => {
                  const pType = String(item.primary_entity_type || '').toLowerCase();
                  const cType = String(item.candidate_entity_type || '').toLowerCase();
                  const hasIwfSide = Boolean(
                    ev.iwf_athlete ||
                    pType === 'iwf_lifters' ||
                    pType === 'iwf_lifter' ||
                    cType === 'iwf_lifters' ||
                    cType === 'iwf_lifter'
                  );
                  const isOwlcmsCand =
                    cType === 'owlcms_lifters' ||
                    cType === 'owlcms_lifter' ||
                    pType === 'owlcms_lifters' ||
                    pType === 'owlcms_lifter' ||
                    Boolean(ev.owlcms_athlete);
                  const isUsawOwlcmsPair = !hasIwfSide && isOwlcmsCand;

                  const iwfAth = ev.iwf_athlete || {};
                  const usawAth = ev.usaw_athlete || {};
                  const owlcmsAth = ev.owlcms_athlete || {};
                  const candAth = isOwlcmsCand ? owlcmsAth : usawAth;

                  const iwfDbId = iwfAth.db_lifter_id || (pType.startsWith('iwf_') ? item.primary_entity_id : item.candidate_entity_id);
                  const iwfRegistryId = iwfAth.iwf_lifter_id || null;
                  const iwfBioUrl = ev.iwf_athlete_url || iwfAth.iwf_athlete_url || null;
                  const extractDobFromUrl = (url?: string | null) => url?.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || null;
                  const iwfDob = extractDobFromUrl(iwfBioUrl) || iwfAth.birth_year || '—';
                  const iwfGender = iwfAth.gender || '—';
                  const iwfCountry = iwfAth.country_name || iwfAth.country_code || '—';

                  const leftUsawId = usawAth.lifter_id || (pType.startsWith('usaw_') ? item.primary_entity_id : item.candidate_entity_id);
                  const leftUsawMember = usawAth.membership_number || ev.membership_number || null;
                  const leftUsawSport80 = usawAth.internal_id || ev.internal_ids?.[0] || null;
                  const leftUsawAffil = [usawAth.wso, usawAth.club_name].filter(Boolean).join(' • ') || '—';
                  const leftUsawHref = leftUsawMember ? `/athlete/${leftUsawMember}` : `/athlete/u-${leftUsawId}`;

                  const candDbId = candAth.lifter_id || (isOwlcmsCand
                    ? (cType.startsWith('owlcms_') ? item.candidate_entity_id : item.primary_entity_id)
                    : (cType.startsWith('usaw_') ? item.candidate_entity_id : item.primary_entity_id));
                  const usawMemberNumber = candAth.membership_number || ev.membership_number || null;
                  const sport80Id = !isOwlcmsCand ? (candAth.internal_id || ev.internal_ids?.[0] || null) : null;
                  const candBirthYear = candAth.birth_year || '—';
                  const candGender = candAth.gender || '—';
                  const candAffiliation = [candAth.wso, candAth.club_name].filter(Boolean).join(' • ') || '—';
                  const candOwlHref = isOwlcmsCand
                    ? `/athlete/owlcms/${candDbId}`
                    : (usawMemberNumber ? `/athlete/${usawMemberNumber}` : `/athlete/u-${candDbId}`);

                  const leftResults: any[] = isUsawOwlcmsPair
                    ? (Array.isArray(ev.usaw_results) ? ev.usaw_results : [])
                    : (Array.isArray(ev.iwf_results) ? ev.iwf_results : []);
                  const candResults: any[] = isOwlcmsCand
                    ? (Array.isArray(ev.owlcms_results) ? ev.owlcms_results : (Array.isArray(ev.candidate_results) ? ev.candidate_results : []))
                    : (Array.isArray(ev.usaw_results) ? ev.usaw_results : (Array.isArray(ev.candidate_results) ? ev.candidate_results : []));
                  const flaggedReason = ev.reason || ev.match_reason || ev.flagged_reason || null;
                  const breakdownList: string[] = Array.isArray(ev.breakdown)
                    ? ev.breakdown
                    : Array.isArray(ev.evidence_breakdown)
                      ? ev.evidence_breakdown
                      : [];

                  return (
                    <div className="space-y-4">
                      {/* 2-Column Side-by-Side Profile Cards */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        {/* Left Profile Card (IWF when present, else USAW for USAW ↔ OWLCMS) */}
                        {isUsawOwlcmsPair ? (
                          <div className="p-3.5 rounded-xl bg-app-tertiary border border-app-primary space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 dark:text-sky-400">
                                USAW Athlete Profile
                              </span>
                              <span className="text-[10px] font-mono text-app-tertiary dark:text-app-muted">
                                DB #{leftUsawId || '—'}{leftUsawMember ? ` • Member #${leftUsawMember}` : ''}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-app-primary">
                              {usawAth.athlete_name || 'USAW Athlete'}
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px] text-app-secondary">
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Birth Year</span>
                                <span className="font-mono">{usawAth.birth_year || '—'}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Gender</span>
                                <span>{usawAth.gender || '—'}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">WSO / Club</span>
                                <span className="truncate block" title={leftUsawAffil}>{leftUsawAffil}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-3 pt-1 text-[11px] flex-wrap">
                              <Link
                                href={leftUsawHref}
                                target="_blank"
                                className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-1"
                              >
                                <span>OWLanalytics Profile</span>
                                <ExternalLink className="w-3 h-3" />
                              </Link>
                              {leftUsawSport80 && (
                                <a
                                  href={`https://usaweightlifting.sport80.com/public/rankings/member/${leftUsawSport80}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-1"
                                >
                                  <span>Official Sport80 Profile (#{leftUsawSport80})</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="p-3.5 rounded-xl bg-app-tertiary border border-app-primary space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 dark:text-sky-400">
                                IWF Athlete Profile
                              </span>
                              <span className="text-[10px] font-mono text-app-tertiary dark:text-app-muted">
                                DB #{iwfDbId || '—'}{iwfRegistryId ? ` • IWF #${iwfRegistryId}` : ''}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-app-primary">
                              {iwfAth.athlete_name || 'IWF Athlete'}
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px] text-app-secondary">
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">DOB / Year</span>
                                <span className="font-mono">{iwfDob}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Gender</span>
                                <span>{iwfGender}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Country</span>
                                <span>{iwfCountry}</span>
                              </div>
                            </div>
                            {(iwfRegistryId || iwfBioUrl) && (
                              <div className="flex items-center gap-3 pt-1 text-[11px] flex-wrap">
                                {iwfRegistryId && (
                                  <Link
                                    href={`/athlete/iwf/${iwfRegistryId}`}
                                    target="_blank"
                                    className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-1"
                                  >
                                    <span>OWLanalytics Profile</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </Link>
                                )}
                                {iwfBioUrl && (
                                  <a
                                    href={iwfBioUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-1"
                                  >
                                    <span>IWF Bio Page</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Right: USAW or OWLCMS Profile */}
                        <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/30 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
                              {isOwlcmsCand ? 'OWLCMS Athlete Profile' : 'USAW Athlete Profile'}
                            </span>
                            <span className="text-[10px] font-mono text-app-tertiary dark:text-app-muted">
                              DB #{candDbId || '—'}{usawMemberNumber ? ` • Member #${usawMemberNumber}` : ''}
                            </span>
                          </div>
                          <div className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
                            {candAth.athlete_name || (isOwlcmsCand ? 'OWLCMS Athlete' : 'USAW Athlete')}
                          </div>
                          <div className="grid grid-cols-3 gap-2 text-[11px] text-app-secondary">
                            <div>
                              <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Birth Year</span>
                              <span className="font-mono">{candBirthYear}</span>
                            </div>
                            <div>
                              <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Gender</span>
                              <span>{candGender}</span>
                            </div>
                            <div>
                              <span className="text-app-tertiary dark:text-app-muted block text-[10px]">{isOwlcmsCand ? 'Club' : 'WSO / Club'}</span>
                              <span className="truncate block" title={candAffiliation}>{candAffiliation}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3 pt-1 text-[11px] flex-wrap">
                            <Link
                              href={candOwlHref}
                              target="_blank"
                              className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-1"
                            >
                              <span>OWLanalytics Profile</span>
                              <ExternalLink className="w-3 h-3" />
                            </Link>
                            {sport80Id && (
                              <a
                                href={`https://usaweightlifting.sport80.com/public/rankings/member/${sport80Id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-1"
                              >
                                <span>Official Sport80 Profile (#{sport80Id})</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Inline Match Reason / Score Breakdown */}
                      {(flaggedReason || breakdownList.length > 0) && (
                        <div className="p-2.5 px-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                          {flaggedReason && (
                            <div>
                              <strong>Flagged Reason:</strong> {flaggedReason}
                            </div>
                          )}
                          {breakdownList.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                              {breakdownList.map((chip, idx) => (
                                <span
                                  key={idx}
                                  className="px-2 py-0.5 rounded bg-app-primary dark:bg-black/25 border border-amber-500/30 text-[10px] font-mono text-amber-900 dark:text-amber-100"
                                >
                                  {chip}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Meet Results Comparison */}
                      {(leftResults.length > 0 || candResults.length > 0) && (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div className="p-3 rounded-xl bg-app-tertiary border border-app-primary space-y-2">
                            <span className="text-[11px] font-semibold text-app-primary block">
                              {isUsawOwlcmsPair ? 'USAW' : 'IWF'} Meet Results ({leftResults.length} total)
                            </span>
                            {leftResults.length === 0 ? (
                              <p className="text-[11px] text-app-tertiary dark:text-app-muted italic">
                                No {isUsawOwlcmsPair ? 'USAW' : 'IWF'} meet results found.
                              </p>
                            ) : (
                              <div className="max-h-44 overflow-y-auto divide-y divide-[color:var(--border-primary)] dark:divide-white/5 rounded-lg border border-app-primary dark:border-white/5 bg-app-primary dark:bg-black/20">
                                {leftResults.map((r: any) => {
                                  const meetTitle = isUsawOwlcmsPair
                                    ? (r.meet_name || `Meet #${r.meet_id}`)
                                    : (r.iwf_meets?.meet || `Meet #${r.db_meet_id}`);
                                  const meetDateStr = isUsawOwlcmsPair
                                    ? (r.date || '—')
                                    : (r.iwf_meets?.date_iso || r.iwf_meets?.date || r.date || '—');
                                  const rowKey = isUsawOwlcmsPair ? r.result_id : r.db_result_id;
                                  return (
                                    <div key={rowKey} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                                      <span className="flex items-center gap-2 min-w-0">
                                        <span className="font-mono text-app-tertiary dark:text-app-muted shrink-0">{meetDateStr}</span>
                                        <span className="text-app-primary truncate" title={meetTitle}>{meetTitle}</span>
                                      </span>
                                      <span className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-app-secondary">
                                        <span>{r.weight_class || '—'}</span>
                                        <span>Total: {r.total ?? '—'}</span>
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/15 border border-emerald-300 dark:border-emerald-800/30 space-y-2">
                            <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 block">
                              {isOwlcmsCand ? 'OWLCMS' : 'USAW'} Meet Results ({candResults.length} total)
                            </span>
                            {candResults.length === 0 ? (
                              <p className="text-[11px] text-app-tertiary dark:text-app-muted italic">No {isOwlcmsCand ? 'OWLCMS' : 'USAW'} meet results found.</p>
                            ) : (
                              <div className="max-h-44 overflow-y-auto divide-y divide-[color:var(--border-primary)] dark:divide-white/5 rounded-lg border border-app-primary dark:border-white/5 bg-app-primary dark:bg-black/20">
                                {candResults.map((r: any) => {
                                  const meetTitle = isOwlcmsCand
                                    ? (r.owlcms_meets?.meet_name || `Meet #${r.meet_id}`)
                                    : (r.meet_name || `Meet #${r.meet_id}`);
                                  const meetDateStr = isOwlcmsCand ? (r.owlcms_meets?.start_date || '—') : (r.date || '—');
                                  const weightCls = isOwlcmsCand ? (r.category || '—') : (r.weight_class || '—');
                                  return (
                                    <div key={r.result_id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                                      <span className="flex items-center gap-2 min-w-0">
                                        <span className="font-mono text-app-tertiary dark:text-app-muted shrink-0">{meetDateStr}</span>
                                        <span className="text-app-primary truncate" title={meetTitle}>{meetTitle}</span>
                                      </span>
                                      <span className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-app-secondary">
                                        <span>{weightCls}</span>
                                        <span>Total: {r.total ?? '—'}</span>
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

                      {item.status === 'PENDING' && (
                        <div className="flex items-center gap-2.5 flex-wrap pt-1">
                          <button
                            type="button"
                            disabled={isActing}
                            onClick={() => handleResolve(item.id, 'APPROVED')}
                            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5 shadow"
                          >
                            {isActing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                            <span>Approve Cross-Federation Link</span>
                          </button>
                          <button
                            type="button"
                            disabled={isActing}
                            onClick={() => handleResolve(item.id, 'REJECTED')}
                            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600/20 hover:bg-rose-600/30 text-rose-800 dark:text-rose-300 border border-rose-500/40 transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject Proposal (Leave Database Unchanged)</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 4. Stream: iwf_duplicate */}
                {item.category === 'iwf_duplicate' && (() => {
                  const isBioConflict = Boolean(
                    ev.scraped_bio ||
                    ev.db_bio ||
                    ev.scraped_iwf_id ||
                    (Array.isArray(ev.federations) && ev.federations[0] === 'IWF' && ev.federations[1] === 'IWF')
                  );

                  if (isBioConflict) {
                    const dbBio = ev.db_bio || {};
                    const scrapedBio = ev.scraped_bio || {};
                    const otherLifter = ev.other_lifter || {};
                    const dbLifterId = item.primary_entity_id || ev.db_lifter_id;
                    const dbIwfId = ev.db_iwf_id;
                    const scrapedIwfId = ev.scraped_iwf_id || item.candidate_entity_id;
                    const dbBioUrl = ev.db_athlete_url || dbBio.url || null;
                    const scrapedBioUrl = ev.scraped_athlete_url || scrapedBio.url || otherLifter.iwf_athlete_url || null;
                    const extractDobFromUrl = (url?: string | null) => url?.match(/(\d{4}-\d{2}-\d{2})/)?.[1] || null;
                    const dbDob = dbBio.dob || dbBio.date_of_birth || dbBio.birth_date || extractDobFromUrl(dbBioUrl) || dbBio.birth_year || ev.birth_year || '—';
                    const dbGender = dbBio.gender || ev.gender || '—';
                    const dbCountry = dbBio.country_name || dbBio.country_code || dbBio.nation || ev.country_name || ev.country_code || '—';
                    const scrapedDob = scrapedBio.dob || scrapedBio.date_of_birth || scrapedBio.birth_date || extractDobFromUrl(scrapedBioUrl) || scrapedBio.birth_year || otherLifter.birth_year || '—';
                    const scrapedGender = scrapedBio.gender || otherLifter.gender || '—';
                    const scrapedCountry = scrapedBio.country_name || scrapedBio.country_code || scrapedBio.country || scrapedBio.nation || otherLifter.country_name || otherLifter.country_code || '—';
                    const primaryResults: any[] = Array.isArray(ev.primary_results) ? ev.primary_results : [];
                    const otherResults: any[] = Array.isArray(ev.other_results) ? ev.other_results : [];
                    const isSameDbProfile = Boolean(
                      (dbLifterId && ev.other_db_lifter_id && Number(ev.other_db_lifter_id) === Number(dbLifterId)) ||
                      (dbLifterId && otherLifter?.db_lifter_id && Number(otherLifter.db_lifter_id) === Number(dbLifterId)) ||
                      (dbIwfId && scrapedIwfId && Number(dbIwfId) === Number(scrapedIwfId))
                    );
                    const dbDisplayName = ev.db_name || dbBio.name || 'Unknown';
                    const scrapedDisplayName = ev.scraped_name || scrapedBio.name || otherLifter.athlete_name || 'Unknown';
                    const scrapedYearNum = typeof scrapedDob === 'string' && /^\d{4}/.test(scrapedDob)
                      ? Number(scrapedDob.slice(0, 4))
                      : (typeof scrapedDob === 'number' ? scrapedDob : null);
                    const defaultSelectedIds = primaryResults
                      .filter((r: any) =>
                        (ev.db_meet_id && Number(r.db_meet_id) === Number(ev.db_meet_id)) ||
                        (scrapedYearNum && Number(r.birth_year) === scrapedYearNum)
                      )
                      .map((r: any) => Number(r.db_result_id));
                    const selectedSplitIds =
                      bioSplitSelections[item.id] !== undefined
                        ? bioSplitSelections[item.id]
                        : defaultSelectedIds;
                    const toggleSplitResult = (resultId: number) => {
                      setBioSplitSelections((prev) => {
                        const current = prev[item.id] !== undefined ? prev[item.id] : defaultSelectedIds;
                        const next = current.includes(resultId)
                          ? current.filter((id) => id !== resultId)
                          : [...current, resultId];
                        return { ...prev, [item.id]: next };
                      });
                    };
                    const selectedOtherSplitIds = bioOtherSplitSelections[item.id] || [];
                    const toggleOtherSplitResult = (resultId: number) => {
                      setBioOtherSplitSelections((prev) => {
                        const current = prev[item.id] || [];
                        const next = current.includes(resultId)
                          ? current.filter((id) => id !== resultId)
                          : [...current, resultId];
                        return { ...prev, [item.id]: next };
                      });
                    };

                    return (
                      <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          {/* Stored Database IWF Profile */}
                          <div className="p-3.5 rounded-xl bg-app-tertiary border border-app-primary space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-sky-800 dark:text-sky-400">
                                Stored Database Profile (IWF)
                              </span>
                              <span className="text-[10px] font-mono text-app-tertiary dark:text-app-muted">
                                DB #{dbLifterId || '—'} • IWF #{dbIwfId || '—'}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-app-primary">
                              {ev.db_name || dbBio.name || 'Unknown'}
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px] text-app-secondary">
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">DOB / Year</span>
                                <span className="font-mono">{dbDob}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Gender</span>
                                <span>{dbGender}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Country</span>
                                <span>{dbCountry}</span>
                              </div>
                            </div>
                            {(dbIwfId || dbBioUrl) && (
                              <div className="flex items-center gap-3 pt-1 text-[11px]">
                                {dbIwfId && (
                                  <Link
                                    href={`/athlete/iwf/${dbIwfId}`}
                                    target="_blank"
                                    className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-1"
                                  >
                                    <span>OWLanalytics Profile</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </Link>
                                )}
                                {dbBioUrl && (
                                  <a
                                    href={dbBioUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 inline-flex items-center gap-1"
                                  >
                                    <span>IWF Bio Page</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Scraped Official IWF Bio */}
                          <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/30 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400">
                                Scraped Official Bio (IWF)
                              </span>
                              <span className="text-[10px] font-mono text-app-tertiary dark:text-app-muted">
                                {ev.other_db_lifter_id ? `DB #${ev.other_db_lifter_id} • ` : ''}IWF #{scrapedIwfId || '—'}
                              </span>
                            </div>
                            <div className="text-sm font-bold text-app-primary">
                              {ev.scraped_name || scrapedBio.name || 'Unknown'}
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px] text-app-secondary">
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">DOB / Year</span>
                                <span className="font-mono">{scrapedDob}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Gender</span>
                                <span>{scrapedGender}</span>
                              </div>
                              <div>
                                <span className="text-app-tertiary dark:text-app-muted block text-[10px]">Country</span>
                                <span>{scrapedCountry}</span>
                              </div>
                            </div>
                            {((ev.other_db_lifter_id && scrapedIwfId) || scrapedBioUrl) && (
                              <div className="flex items-center gap-3 pt-1 text-[11px]">
                                {ev.other_db_lifter_id && scrapedIwfId && (
                                  <Link
                                    href={`/athlete/iwf/${scrapedIwfId}`}
                                    target="_blank"
                                    className="text-indigo-800 dark:text-indigo-400 hover:text-indigo-900 dark:hover:text-indigo-300 inline-flex items-center gap-1"
                                  >
                                    <span>OWLanalytics Profile</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </Link>
                                )}
                                {scrapedBioUrl && (
                                  <a
                                    href={scrapedBioUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-amber-800 dark:text-amber-400 hover:text-amber-900 dark:hover:text-amber-300 inline-flex items-center gap-1"
                                  >
                                    <span>IWF Bio Page</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {ev.reason && (
                          <div className="p-3 rounded-xl bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/10 text-xs text-app-secondary">
                            <strong className="text-app-primary">Flagged Reason:</strong> {ev.reason}
                          </div>
                        )}

                        {item.status === 'APPROVED' && (ev.split_profile_backup || ev.migrated_profile_backup || ev.linked_second_db_lifter_id) && (
                          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-900 dark:text-emerald-200">
                            {ev.split_profile_backup ? (
                              <span>
                                <strong>Resolution:</strong> Split{' '}
                                <strong>{ev.split_profile_backup.moved_results?.length ?? 0}</strong> meet result(s) from{' '}
                                <code className="text-emerald-900 dark:text-emerald-100">DB #{ev.split_profile_backup.from_db_lifter_id}</code> onto distinct profile{' '}
                                <code className="text-emerald-900 dark:text-emerald-100">DB #{ev.split_profile_backup.to_db_lifter_id}</code> (IWF #{scrapedIwfId}, no alias link).
                              </span>
                            ) : ev.migrated_profile_backup ? (
                              <span>
                                <strong>Resolution:</strong> Migrated{' '}
                                <strong>{ev.migrated_profile_backup.moved_results?.length ?? 0}</strong> meet result(s) from{' '}
                                <code className="text-emerald-900 dark:text-emerald-100">DB #{ev.migrated_profile_backup.from_db_lifter_id}</code> to{' '}
                                <code className="text-emerald-900 dark:text-emerald-100">DB #{ev.migrated_profile_backup.to_db_lifter_id}</code> (IWF #{scrapedIwfId}) and linked both IWF profiles in <code className="text-emerald-900 dark:text-emerald-100">athlete_aliases</code>.
                              </span>
                            ) : (
                              <span>
                                <strong>Resolution:</strong> Linked{' '}
                                <code className="text-emerald-900 dark:text-emerald-100">DB #{dbLifterId}</code> ↔{' '}
                                <code className="text-emerald-900 dark:text-emerald-100">DB #{ev.linked_second_db_lifter_id}</code> in <code className="text-emerald-900 dark:text-emerald-100">athlete_aliases</code>.
                              </span>
                            )}
                          </div>
                        )}

                        {item.status === 'PENDING' && isSameDbProfile && (
                          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-900 dark:text-sky-200">
                            <strong>Same Athlete Profile Detected</strong> (<code>DB #{dbLifterId}</code> •{' '}
                            <code>IWF #{dbIwfId || scrapedIwfId}</code>): Both records point to the same profile with a name
                            formatting difference (<code>{dbDisplayName}</code> vs <code>{scrapedDisplayName}</code>). No profile
                            linking or result migration is needed.
                          </div>
                        )}

                        {item.status === 'PENDING' && primaryResults.length > 0 && (
                          <div className="p-3 rounded-xl bg-app-tertiary border border-app-primary space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] font-semibold text-app-primary">
                                {isSameDbProfile
                                  ? `Meet Results on ${dbIwfId ? `IWF #${dbIwfId} ` : ''}(DB #${dbLifterId}) (${primaryResults.length} total)`
                                  : `Meet Results on ${dbIwfId ? `IWF #${dbIwfId} ` : ''}(DB #${dbLifterId}) (${primaryResults.length} total) — select any results belonging to IWF #${scrapedIwfId} to move:`}
                              </span>
                              {!isSameDbProfile && (
                                <div className="flex items-center gap-2 text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setBioSplitSelections((prev) => ({
                                        ...prev,
                                        [item.id]: primaryResults.map((r: any) => Number(r.db_result_id)),
                                      }))
                                    }
                                    className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 cursor-pointer"
                                  >
                                    Select All
                                  </button>
                                  <span className="text-app-tertiary dark:text-app-muted">•</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setBioSplitSelections((prev) => ({ ...prev, [item.id]: [] }))
                                    }
                                    className="text-app-tertiary dark:text-app-muted hover:text-app-primary cursor-pointer"
                                  >
                                    Clear
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className="max-h-48 overflow-y-auto divide-y divide-[color:var(--border-primary)] dark:divide-white/5 rounded-lg border border-app-primary dark:border-white/5 bg-app-primary dark:bg-black/20">
                              {primaryResults.map((r: any) => {
                                const rid = Number(r.db_result_id);
                                const checked = !isSameDbProfile && selectedSplitIds.includes(rid);
                                const meetTitle = r.iwf_meets?.meet || `Meet #${r.db_meet_id}`;
                                const meetDateStr = r.iwf_meets?.date_iso || r.iwf_meets?.date || r.date || '—';
                                return (
                                  <label
                                    key={rid}
                                    className={`flex items-center justify-between gap-3 px-2.5 py-1.5 text-[11px] ${
                                      isSameDbProfile ? '' : 'cursor-pointer hover:bg-app-surface dark:hover:bg-white/[0.04]'
                                    } ${checked ? 'bg-purple-500/10' : ''}`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      {!isSameDbProfile && (
                                        <input
                                          type="checkbox"
                                          checked={checked}
                                          onChange={() => toggleSplitResult(rid)}
                                          className="rounded border-app-primary dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-purple-800 dark:text-purple-500 focus:ring-0"
                                        />
                                      )}
                                      <span className="font-mono text-app-tertiary dark:text-app-muted shrink-0">{meetDateStr}</span>
                                      <span className="text-app-primary truncate" title={meetTitle}>{meetTitle}</span>
                                    </span>
                                    <span className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-app-secondary">
                                      <span>{r.weight_class || '—'}</span>
                                      <span>Total: {r.total ?? '—'}</span>
                                      {r.birth_year && <span className="text-app-tertiary dark:text-app-muted">b.{r.birth_year}</span>}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {item.status === 'PENDING' && !isSameDbProfile && otherResults.length > 0 && (
                          <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/30 space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[11px] font-semibold text-app-primary">
                                Meet Results on {scrapedIwfId ? `IWF #${scrapedIwfId} ` : ''}(DB #{ev.other_db_lifter_id || otherLifter.db_lifter_id}) ({otherResults.length} total) — select any results belonging to IWF #{dbIwfId} to move:
                              </span>
                              <div className="flex items-center gap-2 text-[10px]">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBioOtherSplitSelections((prev) => ({
                                      ...prev,
                                      [item.id]: otherResults.map((r: any) => Number(r.db_result_id)),
                                    }))
                                  }
                                  className="text-sky-800 dark:text-sky-400 hover:text-sky-900 dark:hover:text-sky-300 cursor-pointer"
                                >
                                  Select All
                                </button>
                                <span className="text-app-tertiary dark:text-app-muted">•</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBioOtherSplitSelections((prev) => ({ ...prev, [item.id]: [] }))
                                  }
                                  className="text-app-tertiary dark:text-app-muted hover:text-app-primary cursor-pointer"
                                >
                                  Clear
                                </button>
                              </div>
                            </div>
                            <div className="max-h-48 overflow-y-auto divide-y divide-[color:var(--border-primary)] dark:divide-white/5 rounded-lg border border-app-primary dark:border-white/5 bg-app-primary dark:bg-black/20">
                              {otherResults.map((r: any) => {
                                const rid = Number(r.db_result_id);
                                const checked = selectedOtherSplitIds.includes(rid);
                                const meetTitle = r.iwf_meets?.meet || `Meet #${r.db_meet_id}`;
                                const meetDateStr = r.iwf_meets?.date_iso || r.iwf_meets?.date || r.date || '—';
                                return (
                                  <label
                                    key={rid}
                                    className={`flex items-center justify-between gap-3 px-2.5 py-1.5 text-[11px] cursor-pointer hover:bg-app-surface dark:hover:bg-white/[0.04] ${
                                      checked ? 'bg-indigo-500/10' : ''
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => toggleOtherSplitResult(rid)}
                                        className="rounded border-app-primary dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-indigo-800 dark:text-indigo-500 focus:ring-0"
                                      />
                                      <span className="font-mono text-app-tertiary dark:text-app-muted shrink-0">{meetDateStr}</span>
                                      <span className="text-app-primary truncate" title={meetTitle}>{meetTitle}</span>
                                    </span>
                                    <span className="flex items-center gap-2 shrink-0 text-[10px] font-mono text-app-secondary">
                                      <span>{r.weight_class || '—'}</span>
                                      <span>Total: {r.total ?? '—'}</span>
                                      {r.birth_year && <span className="text-app-tertiary dark:text-app-muted">b.{r.birth_year}</span>}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {item.status === 'PENDING' && !isSameDbProfile && (primaryResults.length > 0 || otherResults.length > 0) && (
                          <label className="flex items-center gap-2 text-xs text-app-secondary cursor-pointer select-none pt-1">
                            <input
                              type="checkbox"
                              checked={Boolean(bioSplitLinkMap[item.id])}
                              onChange={(e) =>
                                setBioSplitLinkMap((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.checked,
                                }))
                              }
                              className="rounded border-app-primary dark:border-slate-600 bg-app-secondary dark:bg-slate-900 text-emerald-800 dark:text-emerald-500 focus:ring-0"
                            />
                            <span>
                              Also link both IWF profiles in <code className="text-sky-800 dark:text-sky-400 font-mono text-[11px]">athlete_aliases</code> when moving results
                            </span>
                          </label>
                        )}

                        {item.status === 'PENDING' && (
                          <div className="space-y-2.5 pt-1">
                            {!isSameDbProfile && (
                              <div className="p-2.5 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/10 text-[11px] text-app-secondary leading-relaxed">
                                <strong className="text-app-primary">Resolution Guide:</strong>{' '}
                                <span className="text-emerald-800 dark:text-emerald-300 font-semibold">Same Athlete</span> → Link both IWF IDs (or Migrate All &amp; Link).{' '}
                                <span className="text-purple-800 dark:text-purple-300 font-semibold">Distinct Athletes (Conflated Results)</span> → Check the misattributed results above and click <em>Split Result(s)</em> with the alias-link box unchecked.{' '}
                                <span className="text-rose-800 dark:text-rose-300 font-semibold">Distinct Athletes (No Conflation)</span> → Click <em>Dismiss Flag (No DB Changes)</em> to clear the queue item without modifying any profiles or results.
                              </div>
                            )}
                            <div className="flex items-center gap-2.5 flex-wrap">
                              {isSameDbProfile ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionInProgress === item.id}
                                    onClick={() =>
                                      handleResolve(item.id, 'APPROVED', undefined, {
                                        repair_action: 'CONFIRM_SAME_PROFILE_UPDATE_NAME',
                                      })
                                    }
                                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Confirm Same Athlete &amp; Update Name to &ldquo;{scrapedDisplayName}&rdquo;</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionInProgress === item.id}
                                    onClick={() =>
                                      handleResolve(item.id, 'APPROVED', undefined, {
                                        repair_action: 'CONFIRM_SAME_PROFILE_KEEP_NAME',
                                      })
                                    }
                                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500 text-white transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Confirm Same Athlete (Keep &ldquo;{dbDisplayName}&rdquo;)</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionInProgress === item.id}
                                    onClick={() => handleResolve(item.id, 'APPROVED')}
                                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Approve &amp; Link IWF ↔ IWF Pair</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionInProgress === item.id}
                                    onClick={() =>
                                      handleResolve(item.id, 'APPROVED', undefined, {
                                        repair_action: 'MIGRATE_IWF_PROFILE',
                                      })
                                    }
                                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500 text-white transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                    title="Move all results onto the new IWF ID and keep both IWF bio URLs linked in athlete_aliases"
                                  >
                                    <ArrowRight className="w-3.5 h-3.5" />
                                    <span>Migrate Results to IWF #{scrapedIwfId} &amp; Link Both</span>
                                  </button>
                                  {primaryResults.length > 0 && (
                                    <button
                                      type="button"
                                      disabled={actionInProgress === item.id || selectedSplitIds.length === 0}
                                      onClick={() =>
                                        handleResolve(item.id, 'APPROVED', undefined, {
                                          repair_action: 'SPLIT_IWF_PROFILE',
                                          split_direction: 'PRIMARY_TO_OTHER',
                                          selected_result_ids: selectedSplitIds,
                                          link_profiles: Boolean(bioSplitLinkMap[item.id]),
                                        })
                                      }
                                      className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-purple-700 dark:bg-purple-600 hover:bg-purple-800 dark:hover:bg-purple-500 text-white transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                      title={
                                        bioSplitLinkMap[item.id]
                                          ? `Move selected results from stored profile onto IWF #${scrapedIwfId} and link both profiles`
                                          : `Split selected results off stored profile onto distinct athlete IWF #${scrapedIwfId} (no alias link)`
                                      }
                                    >
                                      <GitFork className="w-3.5 h-3.5" />
                                      <span>
                                        {bioSplitLinkMap[item.id]
                                          ? `Move ${selectedSplitIds.length} Result(s) → IWF #${scrapedIwfId} & Link`
                                          : `Split ${selectedSplitIds.length} Result(s) → IWF #${scrapedIwfId} (Distinct Athletes)`}
                                      </span>
                                    </button>
                                  )}
                                  {otherResults.length > 0 && (
                                    <button
                                      type="button"
                                      disabled={actionInProgress === item.id || selectedOtherSplitIds.length === 0}
                                      onClick={() =>
                                        handleResolve(item.id, 'APPROVED', undefined, {
                                          repair_action: 'SPLIT_IWF_PROFILE',
                                          split_direction: 'OTHER_TO_PRIMARY',
                                          selected_result_ids: selectedOtherSplitIds,
                                          link_profiles: Boolean(bioSplitLinkMap[item.id]),
                                        })
                                      }
                                      className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                      title={
                                        bioSplitLinkMap[item.id]
                                          ? `Move selected results from candidate profile onto IWF #${dbIwfId} and link both profiles`
                                          : `Split selected results off candidate profile onto distinct athlete IWF #${dbIwfId} (no alias link)`
                                      }
                                    >
                                      <GitFork className="w-3.5 h-3.5" />
                                      <span>
                                        {bioSplitLinkMap[item.id]
                                          ? `Move ${selectedOtherSplitIds.length} Result(s) → IWF #${dbIwfId} & Link`
                                          : `Split ${selectedOtherSplitIds.length} Result(s) → IWF #${dbIwfId} (Distinct Athletes)`}
                                      </span>
                                    </button>
                                  )}
                                </>
                              )}
                              <button
                                type="button"
                                disabled={actionInProgress === item.id}
                                onClick={() => handleResolve(item.id, 'REJECTED')}
                                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600/20 hover:bg-rose-600/30 text-rose-800 dark:text-rose-300 border border-rose-500/40 transition disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                                title="Dismiss this review flag without modifying iwf_lifters or iwf_meet_results. If results are conflated, select them above and use Split Result(s) instead."
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Dismiss Flag (No DB Changes)</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  }

                  const dbMeetId = ev.db_meet_id;
                  const iwfMeetId = ev.iwf_meet_id;
                  const dbLifterId = ev.db_lifter_id || ev.all_lifters?.[0]?.db_lifter_id;
                  const iwfLifterId = ev.iwf_lifter_id || ev.all_lifters?.[0]?.iwf_lifter_id;
                  const athleteName = ev.athlete_name || item.title?.replace(/^IWF Same-Meet Duplicate:\s*/, '').split('(')[0]?.trim();
                  const meetName = ev.meet_name || ev.event_name || 'International Competition';

                  const owlanalyticsAthleteUrl = iwfLifterId ? `/athlete/iwf/${iwfLifterId}` : null;
                  const iwfAthleteUrl = ev.iwf_athlete_url || null;
                  const owlanalyticsMeetUrl = ev.owlanalytics_meet_url || (iwfMeetId ? `/meet/iwf/${iwfMeetId}` : (dbMeetId ? `/meet/iwf/${dbMeetId}` : null));
                  const scorecards: any[] = ev.duplicate_scorecards || [];
                  const allLifters: any[] = ev.all_lifters || [];
                  const registeredCategories: string[] = ev.weight_classes || [];
                  const meetYear = ev.meet_date ? String(new Date(ev.meet_date).getFullYear()) : '';
                  const meetDate = ev.meet_date || scorecards[0]?.date || null;
                  const iwfMeetUrl = getOfficialIwfMeetUrl(iwfMeetId, meetDate) || ev.iwf_meet_url || null;
                  const formattedMeetDate = meetDate ? formatDisplayDate(meetDate) : (meetYear || 'Date Unspecified');

                  const countryCode = ev.country_code || scorecards[0]?.country_code || '';
                  const countryName = ev.country_name || scorecards[0]?.country_name || '';
                  const countryLabel = countryName ? `${countryName}${countryCode ? ` (${countryCode})` : ''}` : countryCode;

                  const gender = ev.gender || (scorecards[0]?.gender === 'M' || scorecards[0]?.gender === 'Men' ? 'Men' : scorecards[0]?.gender === 'F' || scorecards[0]?.gender === 'Women' ? 'Women' : null);
                  const divisionLabel = gender ? (gender === 'Men' ? "Men's Division" : "Women's Division") : null;

                  const flaggedClassesLabel = registeredCategories.length > 0
                    ? registeredCategories.map((wc: string) => {
                      if (gender && !wc.toLowerCase().includes(gender.toLowerCase())) {
                        return `${gender === 'Men' ? "Men's" : "Women's"} ${wc}`;
                      }
                      return wc;
                    }).join(' & ')
                    : 'Multiple Weight Classes';

                  const isMissingCategoryInDb = registeredCategories.length > scorecards.length;

                  // Discover all available athlete profiles (fallback to primary if all_lifters array is empty)
                  const displayLifters = allLifters.length > 0
                    ? allLifters
                    : (dbLifterId || iwfLifterId)
                      ? [{
                        db_lifter_id: dbLifterId,
                        iwf_lifter_id: iwfLifterId,
                        athlete_name: athleteName,
                        country_code: countryCode,
                        country_name: countryName,
                        birth_year: ev.birth_year,
                        iwf_url: iwfAthleteUrl
                      }]
                      : [];

                  // Deterministic Person 1, Person 2 mapping across discovered lifters
                  const lifterPersonMap = new Map<number, { personIndex: number; birthYear?: number | string | null; lifterName: string }>();
                  displayLifters.forEach((l: any, idx: number) => {
                    if (l.db_lifter_id) {
                      lifterPersonMap.set(l.db_lifter_id, {
                        personIndex: idx + 1,
                        birthYear: l.birth_year,
                        lifterName: l.athlete_name
                      });
                    }
                  });

                  // Dynamically evaluate database attribution across scorecards
                  const lifterGroupsMap = new Map<number, { db_lifter_id: number; lifter_name: string; results: any[] }>();
                  scorecards.forEach((sc: any) => {
                    const lId = sc.db_lifter_id || dbLifterId || 0;
                    if (!lifterGroupsMap.has(lId)) {
                      lifterGroupsMap.set(lId, {
                        db_lifter_id: lId,
                        lifter_name: sc.lifter_name || athleteName || 'Athlete',
                        results: []
                      });
                    }
                    lifterGroupsMap.get(lId)!.results.push(sc);
                  });
                  const lifterGroups = Array.from(lifterGroupsMap.values());
                  const isSplitAcrossMultipleProfiles = lifterGroups.length > 1;
                  const isHomonymDisambiguation = allLifters.length > 1 && scorecards.length <= 1;
                  const isMultiCategorySingleLifter = scorecards.length > 1 && !isSplitAcrossMultipleProfiles;

                  // Person lookup for single-result disambiguation
                  const singleAttributedLifterId = scorecards[0]?.db_lifter_id || dbLifterId || lifterGroups[0]?.db_lifter_id;
                  const singleAttributedPInfo = singleAttributedLifterId ? lifterPersonMap.get(singleAttributedLifterId) : undefined;
                  const singleAttributedPNumber = singleAttributedPInfo?.personIndex;
                  const singleAttributedPYear = singleAttributedPInfo?.birthYear || scorecards[0]?.birth_year;
                  const alternatePersons = displayLifters
                    .filter((l: any) => l.db_lifter_id !== singleAttributedLifterId)
                    .map((l: any) => {
                      const p = lifterPersonMap.get(l.db_lifter_id);
                      return `Person ${p?.personIndex || '?'}${p?.birthYear ? ` (b. ${p.birthYear})` : ''} [Database Lifter #${l.db_lifter_id}]`;
                    })
                    .join(' or ');

                  return (
                    <div className="space-y-3.5">
                      {/* Competition Context Matrix */}
                      <div className="p-3 bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 rounded-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div className="min-w-0">
                          <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted block mb-0.5">Competition</span>
                          <span className="font-semibold text-app-primary block truncate" title={meetName}>
                            {meetName}
                          </span>
                          <div className="space-y-0.5 mt-0.5">
                            <span className="text-[11px] text-indigo-800 dark:text-indigo-400 font-semibold block font-mono" title="Canonical competition identifier on iwf.sport (event_id)">
                              {iwfMeetId ? `Official IWF Event #${iwfMeetId}` : `Database Meet #${dbMeetId || 'Unknown'}`}
                            </span>
                            <span className="text-[10px] text-app-tertiary dark:text-app-muted font-mono block" title="Local database table primary key">
                              iwf_meets.db_meet_id: {dbMeetId}
                            </span>
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted block mb-0.5">Competition Date</span>
                          <span className="font-semibold text-app-primary">
                            {formattedMeetDate}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted block mb-0.5">Division &amp; Country</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {divisionLabel && (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${gender === 'Men'
                                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/80 dark:text-indigo-300 dark:border-indigo-700/60'
                                  : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 dark:border-rose-700/60'
                                }`}>
                                {divisionLabel}
                              </span>
                            )}
                            {countryLabel && (
                              <span className="text-app-secondary font-medium">
                                {countryLabel}
                              </span>
                            )}
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted block mb-0.5">Flagged Weight Classes</span>
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/10 dark:bg-amber-950/80 border border-amber-500/30 text-amber-800 dark:text-amber-300 inline-block">
                            {flaggedClassesLabel}
                          </span>
                        </div>

                        {/* Embedded Competition Verification Links */}
                        {(owlanalyticsMeetUrl || iwfMeetUrl) && (
                          <div className="sm:col-span-2 lg:col-span-4 pt-2.5 border-t border-app-primary flex items-center gap-2 flex-wrap text-xs">
                            <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted tracking-wider mr-1">Competition Verification:</span>
                            {owlanalyticsMeetUrl && (
                              <Link
                                href={owlanalyticsMeetUrl}
                                target="_blank"
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:text-indigo-900 border border-indigo-200 hover:border-indigo-300 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 dark:text-indigo-300 dark:hover:text-indigo-200 dark:border-indigo-700/50 dark:hover:border-indigo-500 transition flex items-center gap-1.5"
                                title="View competition results on OWLanalytics"
                              >
                                <span>OWLanalytics Meet Results</span>
                                <ExternalLink className="w-3 h-3 text-indigo-800 dark:text-indigo-400" />
                              </Link>
                            )}
                            {iwfMeetUrl && (
                              <a
                                href={iwfMeetUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-700 hover:text-sky-900 border border-sky-200 hover:border-sky-300 dark:bg-sky-950/60 dark:hover:bg-sky-900/60 dark:text-sky-300 dark:hover:text-sky-200 dark:border-sky-800/50 dark:hover:border-sky-600 transition flex items-center gap-1.5"
                                title="Official IWF Competition Results Page"
                              >
                                <span>Official IWF Meet Results</span>
                                <ExternalLink className="w-3 h-3 text-sky-800 dark:text-sky-400" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Prominent Operational Diagnostic Brief */}
                      <div className="p-3.5 rounded-xl bg-amber-500/[0.03] border border-amber-500/25 text-xs space-y-2.5 shadow-sm">
                        <div className="flex items-center justify-between gap-2 border-b border-app-primary pb-2">
                          <div className="flex items-center gap-2 font-bold text-app-primary text-xs">
                            <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-500 shrink-0" />
                            <span>
                              {isHomonymDisambiguation
                                ? 'Operational Review Brief: Homonym Athlete Profile Disambiguation'
                                : isSplitAcrossMultipleProfiles
                                  ? 'Operational Review Brief: Split Homonym Multi-Scorecard Verification'
                                  : 'Operational Review Brief: Same-Meet Multi-Category Competitor Verification'}
                            </span>
                          </div>
                          <span className="px-2.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                            Anomaly Verification Required
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                          {/* Panel 1: Current Database State */}
                          <div className="p-2.5 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-1">
                            <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted tracking-wider block">1. Current Database State</span>
                            <div className="text-app-primary text-xs leading-relaxed">
                              {scorecards.length > 0 ? (
                                isSplitAcrossMultipleProfiles ? (
                                  <div className="space-y-1.5">
                                    <div>
                                      <span className="font-semibold text-rose-800 dark:text-rose-400">Results Split Across {lifterGroups.length} Profiles:</span>{' '}
                                      The {scorecards.length} results in <code className="text-sky-800 dark:text-sky-400 font-mono text-[11px]">iwf_meet_results</code> are currently divided across distinct lifters:
                                    </div>
                                    <div className="space-y-1 pl-1">
                                      {lifterGroups.map((lg) => {
                                        const pInfo = lifterPersonMap.get(lg.db_lifter_id);
                                        const pNumber = pInfo?.personIndex;
                                        const pYear = pInfo?.birthYear || lg.results.find((r: any) => r.birth_year)?.birth_year;
                                        return (
                                          <div key={lg.db_lifter_id} className="text-[11px] font-mono leading-tight">
                                            <code className="text-sky-800 dark:text-sky-400 font-semibold">
                                              iwf_lifters.db_lifter_id: #{lg.db_lifter_id}
                                            </code>{' '}
                                            <span className="text-app-secondary font-sans font-semibold">
                                              ({lg.lifter_name}{pNumber ? ` — Person ${pNumber}` : ''}{pYear ? `, b. ${pYear}` : ''})
                                            </span>
                                            <div className="text-app-tertiary dark:text-app-muted pl-2">
                                              {lg.results.map((r: any) => (
                                                <span key={r.db_result_id} className="block">
                                                  ↳ Result #{r.db_result_id} ({r.gender === 'M' || r.gender === 'Men' ? "Men's " : r.gender === 'F' || r.gender === 'Women' ? "Women's " : ''}{r.weight_class || 'Class'}{r.body_weight_kg ? ` • ${r.body_weight_kg} kg BW` : ''}{r.total ? ` • ${r.total} kg Total` : ''})
                                                </span>
                                              ))}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                    <div className="text-[10px] text-app-tertiary dark:text-app-muted pt-0.5">
                                      Primary-source records share matching names, but database ingestion has already divided them into separate lifter profiles.
                                    </div>
                                  </div>
                                ) : isHomonymDisambiguation ? (
                                  <div className="space-y-1.5">
                                    <div>
                                      <span className="font-semibold text-emerald-800 dark:text-emerald-400">Single Result Ingested:</span>{' '}
                                      The single recorded result in <code className="text-sky-800 dark:text-sky-400 font-mono text-[11px]">iwf_meet_results</code> for Event #{iwfMeetId || dbMeetId} is currently attributed to:
                                    </div>
                                    <div className="font-mono text-[11px]">
                                      <code className="text-sky-800 dark:text-sky-400 font-semibold">iwf_lifters.db_lifter_id: #{singleAttributedLifterId || 'Unknown'}</code>{' '}
                                      <span className="font-sans text-app-secondary font-semibold">
                                        ({athleteName}{displayLifters.length > 1 ? ` — Person ${singleAttributedPNumber || 1}` : ''}{singleAttributedPYear ? `, b. ${singleAttributedPYear}` : ''})
                                      </span>
                                    </div>
                                    {scorecards[0] && (
                                      <div className="text-[11px] text-app-secondary pl-2 font-mono">
                                        ↳ Result #{scorecards[0].db_result_id}: {scorecards[0].gender === 'M' || scorecards[0].gender === 'Men' ? "Men's " : scorecards[0].gender === 'F' || scorecards[0].gender === 'Women' ? "Women's " : ''}{scorecards[0].weight_class || 'Weight Class'}{scorecards[0].body_weight_kg ? ` (${scorecards[0].body_weight_kg} kg BW` : ''}{scorecards[0].total ? `, ${scorecards[0].total} kg Total)` : ')'}
                                      </div>
                                    )}
                                    <div className="text-[10px] text-app-tertiary dark:text-app-muted pt-0.5">
                                      Notice: Only 1 scorecard exists in <code className="text-sky-800 dark:text-sky-400">iwf_meet_results</code> for this meet, while {allLifters.length} distinct athlete profiles exist in <code className="text-sky-800 dark:text-sky-400">iwf_lifters</code>.
                                    </div>
                                  </div>
                                ) : (
                                  <div className="space-y-1.5">
                                    <div>
                                      <span className="font-semibold text-emerald-800 dark:text-emerald-400">Single Profile Attribution:</span>{' '}
                                      All <strong>{scorecards.length} distinct results</strong> in <code className="text-sky-800 dark:text-sky-400 font-mono text-[11px]">iwf_meet_results</code> are currently attributed to:
                                    </div>
                                    <div className="font-mono text-[11px]">
                                      <code className="text-sky-800 dark:text-sky-400 font-semibold">iwf_lifters.db_lifter_id: #{singleAttributedLifterId || 'Unknown'}</code>{' '}
                                      <span className="font-sans text-app-secondary font-semibold">
                                        ({athleteName}{displayLifters.length > 1 ? ` — Person ${singleAttributedPNumber || 1}` : ''}{singleAttributedPYear ? `, b. ${singleAttributedPYear}` : ''})
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-app-secondary space-y-0.5 pl-2 font-mono">
                                      {scorecards.map((sc: any) => (
                                        <div key={sc.db_result_id}>
                                          ↳ Result #{sc.db_result_id}: {sc.gender === 'M' || sc.gender === 'Men' ? "Men's " : sc.gender === 'F' || sc.gender === 'Women' ? "Women's " : ''}{sc.weight_class || 'Weight Class'}{sc.body_weight_kg ? ` (${sc.body_weight_kg} kg BW` : ''}{sc.total ? `, ${sc.total} kg Total)` : ')'}
                                        </div>
                                      ))}
                                    </div>
                                    <div className="text-[10px] text-app-tertiary dark:text-app-muted pt-0.5">
                                      This athlete's public profile currently displays all {scorecards.length} competition entries.
                                    </div>
                                  </div>
                                )
                              ) : (
                                <span>No active competition results found in <code className="text-sky-800 dark:text-sky-400 font-mono text-[11px]">iwf_meet_results</code> for Meet #{dbMeetId || 'Unknown'}.</span>
                              )}
                            </div>
                          </div>

                          {/* Panel 2: Flagged Hypothesis / Claim */}
                          <div className="p-2.5 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-1">
                            <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted tracking-wider block">2. Flagged Hypothesis / Claim</span>
                            <p className="text-app-primary text-xs leading-relaxed">
                              {scorecards.length === 0 ? (
                                <>
                                  The review item was staged for <strong>{athleteName}</strong> in <strong>{meetName || `Meet #${dbMeetId}`}</strong> ({flaggedClassesLabel}).
                                  <span className="block mt-1 text-app-secondary">
                                    Flagged by the historical catalog seeder, but zero competition results are currently recorded in the database for this meet.
                                  </span>
                                </>
                              ) : isHomonymDisambiguation ? (
                                <>
                                  Multiple distinct international lifters named <strong>{athleteName}</strong> exist in the registry ({allLifters.length} profiles detected in <code className="text-sky-800 dark:text-sky-400 font-mono text-[11px]">iwf_lifters</code>).
                                  <span className="block mt-1 text-app-secondary">
                                    Flagged to verify whether this single competition result legitimately belongs to Database Lifter #{singleAttributedLifterId} (Person {singleAttributedPNumber || 1}{singleAttributedPYear ? `, b. ${singleAttributedPYear}` : ''}) or requires reassignment to {alternatePersons || 'a candidate homonym profile'}.
                                  </span>
                                </>
                              ) : isSplitAcrossMultipleProfiles ? (
                                <>
                                  Primary records on <code className="text-amber-800 dark:text-amber-500 font-mono text-[11px]">iwf.sport</code> list {scorecards.length} results under <strong>{athleteName}</strong> for Event #{iwfMeetId || dbMeetId}.
                                  <span className="block mt-1 text-app-secondary">
                                    Flagged to confirm that these results legitimately belong to {lifterGroups.length} separate competitors and should remain divided.
                                  </span>
                                </>
                              ) : (
                                <>
                                  Official primary records on <code className="text-amber-800 dark:text-amber-500 font-mono text-[11px]">iwf.sport</code> list <strong>{athleteName}</strong> in multiple weight classes ({flaggedClassesLabel}) for Event #{iwfMeetId || dbMeetId}.
                                  <span className="block mt-1 text-app-secondary">
                                    Flagged to determine if this was a <strong>legitimate multi-category competitor</strong> or a <strong>collision between two different individuals</strong> sharing a name.
                                  </span>
                                </>
                              )}
                            </p>
                          </div>

                          {/* Panel 3: Administrative Decision Impact */}
                          <div className="p-2.5 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-1.5">
                            <span className="text-[10px] uppercase font-bold text-app-tertiary dark:text-app-muted tracking-wider block">3. Administrative Decision Impact</span>
                            <div className="text-[11px] text-app-secondary space-y-1.5 leading-snug">
                              {scorecards.length === 0 ? (
                                <div>
                                  <strong className="text-app-primary">Dismiss Flag:</strong> Marks the review item resolved with <span className="underline decoration-emerald-500/50">0 database modifications</span>. If this competition was never ingested, execute a targeted re-scrape above.
                                </div>
                              ) : isHomonymDisambiguation ? (
                                <>
                                  <div>
                                    <strong className="text-emerald-800 dark:text-emerald-500">Confirm Attribution:</strong> Validates that Result #{scorecards[0]?.db_result_id} belongs to Database Lifter #{singleAttributedLifterId} ({athleteName} — Person {singleAttributedPNumber || 1}{singleAttributedPYear ? `, b. ${singleAttributedPYear}` : ''}). Resolves the review item with <span className="underline decoration-emerald-500/50">0 database modifications</span>.
                                  </div>
                                  <div>
                                    <strong className="text-indigo-800 dark:text-indigo-300">Reassign Attribution:</strong> If this competition result belongs to {alternatePersons || 'the alternate profile'}, use the per-result tools below to reassign the result to the correct candidate lifter.
                                  </div>
                                </>
                              ) : isSplitAcrossMultipleProfiles ? (
                                <>
                                  <div>
                                    <strong className="text-emerald-800 dark:text-emerald-500">Confirm Separate Athletes:</strong> Confirms results belong to distinct individuals. Marks resolved with <span className="underline decoration-emerald-500/50">0 database modifications</span>, preserving existing separate profiles.
                                  </div>
                                  <div>
                                    <strong className="text-indigo-800 dark:text-indigo-300">Reassign / Consolidate Result:</strong> If results were misattributed or belong to one athlete, use the per-result tools below to reassign or merge profiles.
                                  </div>
                                </>
                              ) : (
                                <>
                                  <div>
                                    <strong className="text-emerald-800 dark:text-emerald-500">Confirm Dual Entry:</strong> Affirms single-athlete multi-entry claim. Marks resolved with <span className="underline decoration-emerald-500/50">0 database modifications</span>, preserving all results on this profile.
                                  </div>
                                  <div>
                                    <strong className="text-indigo-800 dark:text-indigo-300">Split / Reassign Result:</strong> Denies single-athlete claim. Use the per-result tools below to reassign a result to an existing profile or create a newly provisioned profile.
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* IWF Athlete Registry Profile(s) with Promoted Verification Pills */}
                      {displayLifters.length > 0 && (
                        <div className="p-2.5 px-3 bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 rounded-xl space-y-1.5 text-xs">
                          <span className="text-[10px] uppercase tracking-wider font-semibold text-app-tertiary dark:text-app-muted">
                            {displayLifters.length > 1
                              ? `Multiple IWF Lifter Accounts Detected in iwf_lifters (${displayLifters.length})`
                              : `IWF Athlete Registry Profile in iwf_lifters`}
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {displayLifters.map((l: any, idx: number) => {
                              const iwfProfileUrl = l.iwf_athlete_url || l.iwf_url || null;
                              return (
                                <div key={idx} className="p-2.5 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 flex items-center justify-between gap-2 text-[11px] flex-wrap">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <strong className="text-app-primary truncate">
                                        {l.athlete_name} (Person {idx + 1}{l.birth_year ? `, b. ${l.birth_year}` : ''})
                                      </strong>
                                    </div>
                                    <div className="text-[10px] text-app-tertiary dark:text-app-muted font-mono mt-0.5">
                                      <code className="text-sky-800 dark:text-sky-400 font-semibold">iwf_lifters.db_lifter_id: #{l.db_lifter_id}</code> {l.country_code ? `• ${l.country_code}` : ''}
                                      {l.iwf_lifter_id ? ` • IWF #${l.iwf_lifter_id}` : ''}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {l.iwf_lifter_id ? (
                                      <Link
                                        href={`/athlete/iwf/${l.iwf_lifter_id}`}
                                        target="_blank"
                                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 hover:text-indigo-900 border border-indigo-200 hover:border-indigo-300 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 dark:text-indigo-300 dark:hover:text-indigo-200 dark:border-indigo-700/50 dark:hover:border-indigo-500 transition flex items-center gap-1.5"
                                        title={`View athlete profile on OWLanalytics for ${l.athlete_name}`}
                                      >
                                        <span>OWLanalytics Athlete Profile</span>
                                        <ExternalLink className="w-3 h-3 text-indigo-800 dark:text-indigo-400" />
                                      </Link>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-app-tertiary border border-app-primary text-app-tertiary dark:text-app-muted">
                                        OWLanalytics Profile (No IWF ID)
                                      </span>
                                    )}
                                    {iwfProfileUrl ? (
                                      <a
                                        href={iwfProfileUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-700 hover:text-sky-900 border border-sky-200 hover:border-sky-300 dark:bg-sky-950/60 dark:hover:bg-sky-900/60 dark:text-sky-300 dark:hover:text-sky-200 dark:border-sky-800/50 dark:hover:border-sky-600 transition flex items-center gap-1.5"
                                        title={`Official IWF Athlete Profile for ${l.athlete_name} (${l.iwf_lifter_id ? `#${l.iwf_lifter_id}` : 'Web Link'})`}
                                      >
                                        <span>Official IWF Athlete Profile {l.iwf_lifter_id ? `(#${l.iwf_lifter_id})` : ''}</span>
                                        <ExternalLink className="w-3 h-3 text-sky-800 dark:text-sky-400" />
                                      </a>
                                    ) : (
                                      <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-app-tertiary border border-app-primary text-app-tertiary dark:text-app-muted">
                                        Official IWF Profile (Unlinked)
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Distinct Meet Results Breakdown */}
                      {scorecards.length > 0 && (
                        <div className="p-3.5 bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 rounded-xl space-y-3">
                          <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-app-primary">
                            <div className="space-y-0.5">
                              <span className="text-xs font-bold text-app-primary block">
                                {isHomonymDisambiguation
                                  ? `Meet Result in Database (${scorecards.length} Recorded Entry)`
                                  : `Distinct Meet Results in Database (${scorecards.length} of ${registeredCategories.length || scorecards.length} Weight Classes Present)`}
                              </span>
                              <div className="text-[11px] text-app-tertiary dark:text-app-muted">
                                {isHomonymDisambiguation ? (
                                  <span className="text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-800 dark:text-emerald-400 inline" />
                                    Single competition result recorded for Event #{iwfMeetId || dbMeetId} in <code className="text-emerald-800 dark:text-emerald-300">iwf_meet_results</code>.
                                  </span>
                                ) : isMissingCategoryInDb ? (
                                  <span className="text-rose-800 dark:text-rose-400 flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3 text-rose-800 dark:text-rose-400 inline" />
                                    Missing weight class in <code className="text-rose-800 dark:text-rose-300">iwf_meet_results</code>. Use Targeted Re-Scrape or repair tools.
                                  </span>
                                ) : (
                                  <span className="text-emerald-800 dark:text-emerald-400 flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-800 dark:text-emerald-400 inline" />
                                    All registered weight classes verified in live database records via tokenized query against <code className="text-emerald-800 dark:text-emerald-300">iwf_meet_results</code>
                                    {ev.last_status_check?.checked_at && (
                                      <span> on {formatEasternDateTime(ev.last_status_check.checked_at)}</span>
                                    )}.
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                disabled={isActing}
                                onClick={() => handleCheckIwfStatus(item)}
                                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-app-primary border border-app-primary transition flex items-center gap-1.5"
                                title="Re-query live database records in iwf_meet_results"
                              >
                                {isActing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                                <span>Re-Check DB</span>
                              </button>
                              {iwfMeetId && meetYear && isMissingCategoryInDb && (
                                <>
                                  <button
                                    type="button"
                                    disabled={!isLocalhost || isActing}
                                    onClick={() => handleRescrapeIwfEvent(item, meetYear, String(iwfMeetId), athleteName || '')}
                                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-700 dark:bg-amber-600 hover:bg-amber-800 dark:hover:bg-amber-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-50 disabled:cursor-not-allowed"
                                    title={`Execute visible local Puppeteer scraper for Event #${iwfMeetId}`}
                                  >
                                    {isActing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
                                    <span>Targeted Re-Scrape</span>
                                  </button>
                                  <LocalhostBadge />
                                  {!isLocalhost && <LocalhostNotice />}
                                </>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            {scorecards.map((sc: any, scIdx: number) => {
                              const cardKey = `${item.id}_${sc.db_result_id}`;
                              const activeMode = iwfRepairModeMap[cardKey] || null;
                              const pInfo = lifterPersonMap.get(sc.db_lifter_id);
                              const pNumber = pInfo?.personIndex;
                              const pYear = pInfo?.birthYear || sc.birth_year;
                              const defaultForm = {
                                athlete_name: sc.lifter_name || athleteName || '',
                                gender: sc.gender || ev.raw_gender || (ev.gender === 'Women' ? 'F' : 'M'),
                                country_code: sc.country_code || ev.country_code || '',
                                country_name: sc.country_name || ev.country_name || '',
                                birth_year: sc.birth_year ? String(sc.birth_year) : (ev.birth_year ? String(ev.birth_year) : ''),
                                iwf_lifter_id: ''
                              };
                              const formState = iwfNewAthleteFormMap[cardKey] || defaultForm;
                              const reassignTarget = iwfReassignTargetMap[cardKey] ?? '';

                              return (
                                <div key={scIdx} className="p-3 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2.5 shadow-sm">
                                  {/* Result Header & Database Table Provenance */}
                                  <div className="space-y-1">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-bold text-app-primary text-xs">
                                          {sc.gender ? (sc.gender === 'M' || sc.gender === 'Men' ? "Men's " : "Women's ") : (ev.gender ? `${ev.gender === 'Men' ? "Men's " : "Women's "}` : '')}{sc.weight_class || 'Weight Class Unspecified'}
                                          {pNumber ? ` (Person ${pNumber}${pYear ? `, b. ${pYear}` : ''})` : ''}
                                        </span>
                                      </div>
                                      {sc.body_weight_kg && (
                                        <span className="text-[11px] text-app-secondary font-mono bg-app-tertiary px-2 py-0.5 rounded border border-app-primary">
                                          Body Weight: <strong className="text-app-primary">{sc.body_weight_kg} kg</strong>
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[11px] font-mono text-app-secondary space-y-0.5">
                                      <div>
                                        <code className="text-amber-800 dark:text-amber-500 font-semibold">iwf_meet_results.db_result_id: #{sc.db_result_id}</code>
                                      </div>
                                      <div>
                                        <code className="text-sky-800 dark:text-sky-400 font-semibold">iwf_lifters.db_lifter_id: #{sc.db_lifter_id || ev.db_lifter_id}</code>{' '}
                                        <span className="text-app-tertiary dark:text-app-muted font-sans font-medium">
                                          ({sc.lifter_name || athleteName}{pNumber ? ` — Person ${pNumber}` : ''}{pYear ? `, b. ${pYear}` : ''})
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  {/* 6-Attempt Progression Matrix */}
                                  <div className="pt-2 border-t border-app-primary space-y-1.5">
                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                      {/* Snatch Attempts */}
                                      <div className="p-2 rounded bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-1">
                                        <div className="flex items-center justify-between text-[11px] text-app-secondary font-medium">
                                          <span>Snatch</span>
                                          <span className="text-app-primary font-bold">Best: {sc.best_snatch ? `${sc.best_snatch} kg` : '-'}</span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-1 text-center font-mono text-xs">
                                          <div className={`p-1 rounded border ${sc.snatch_lift_1 > 0 ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border-emerald-500/40 font-semibold' : sc.snatch_lift_1 < 0 ? 'bg-rose-500/20 text-rose-800 dark:text-rose-400 border-rose-500/40 line-through font-normal' : 'bg-app-tertiary text-app-tertiary dark:text-app-muted border-dashed border-app-primary'}`}>
                                            {sc.snatch_lift_1 !== null && sc.snatch_lift_1 !== undefined ? `${Math.abs(sc.snatch_lift_1)}` : '-'}
                                          </div>
                                          <div className={`p-1 rounded border ${sc.snatch_lift_2 > 0 ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border-emerald-500/40 font-semibold' : sc.snatch_lift_2 < 0 ? 'bg-rose-500/20 text-rose-800 dark:text-rose-400 border-rose-500/40 line-through font-normal' : 'bg-app-tertiary text-app-tertiary dark:text-app-muted border-dashed border-app-primary'}`}>
                                            {sc.snatch_lift_2 !== null && sc.snatch_lift_2 !== undefined ? `${Math.abs(sc.snatch_lift_2)}` : '-'}
                                          </div>
                                          <div className={`p-1 rounded border ${sc.snatch_lift_3 > 0 ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border-emerald-500/40 font-semibold' : sc.snatch_lift_3 < 0 ? 'bg-rose-500/20 text-rose-800 dark:text-rose-400 border-rose-500/40 line-through font-normal' : 'bg-app-tertiary text-app-tertiary dark:text-app-muted border-dashed border-app-primary'}`}>
                                            {sc.snatch_lift_3 !== null && sc.snatch_lift_3 !== undefined ? `${Math.abs(sc.snatch_lift_3)}` : '-'}
                                          </div>
                                        </div>
                                      </div>

                                      {/* Clean & Jerk Attempts */}
                                      <div className="p-2 rounded bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-1">
                                        <div className="flex items-center justify-between text-[11px] text-app-secondary font-medium">
                                          <span>Clean &amp; Jerk</span>
                                          <span className="text-app-primary font-bold">Best: {sc.best_cj ? `${sc.best_cj} kg` : '-'}</span>
                                        </div>
                                        <div className="grid grid-cols-3 gap-1 text-center font-mono text-xs">
                                          <div className={`p-1 rounded border ${sc.cj_lift_1 > 0 ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border-emerald-500/40 font-semibold' : sc.cj_lift_1 < 0 ? 'bg-rose-500/20 text-rose-800 dark:text-rose-400 border-rose-500/40 line-through font-normal' : 'bg-app-tertiary text-app-tertiary dark:text-app-muted border-dashed border-app-primary'}`}>
                                            {sc.cj_lift_1 !== null && sc.cj_lift_1 !== undefined ? `${Math.abs(sc.cj_lift_1)}` : '-'}
                                          </div>
                                          <div className={`p-1 rounded border ${sc.cj_lift_2 > 0 ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border-emerald-500/40 font-semibold' : sc.cj_lift_2 < 0 ? 'bg-rose-500/20 text-rose-800 dark:text-rose-400 border-rose-500/40 line-through font-normal' : 'bg-app-tertiary text-app-tertiary dark:text-app-muted border-dashed border-app-primary'}`}>
                                            {sc.cj_lift_2 !== null && sc.cj_lift_2 !== undefined ? `${Math.abs(sc.cj_lift_2)}` : '-'}
                                          </div>
                                          <div className={`p-1 rounded border ${sc.cj_lift_3 > 0 ? 'bg-emerald-500/20 text-emerald-800 dark:text-emerald-400 border-emerald-500/40 font-semibold' : sc.cj_lift_3 < 0 ? 'bg-rose-500/20 text-rose-800 dark:text-rose-400 border-rose-500/40 line-through font-normal' : 'bg-app-tertiary text-app-tertiary dark:text-app-muted border-dashed border-app-primary'}`}>
                                            {sc.cj_lift_3 !== null && sc.cj_lift_3 !== undefined ? `${Math.abs(sc.cj_lift_3)}` : '-'}
                                          </div>
                                        </div>
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-between text-xs pt-1 px-1 text-app-secondary">
                                      <div>Total: <strong className="text-emerald-800 dark:text-emerald-400 font-mono text-sm font-bold">{sc.total ? `${sc.total} kg` : '—'}</strong></div>
                                    </div>
                                  </div>

                                  {/* Direct Database Repair Toolbar per Result */}
                                  {item.status === 'PENDING' && (
                                    <div className="pt-1.5 border-t border-app-primary space-y-2">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setIwfRepairModeMap(prev => ({
                                              ...prev,
                                              [cardKey]: prev[cardKey] === 'split_new' ? null : 'split_new'
                                            }));
                                            if (!iwfNewAthleteFormMap[cardKey]) {
                                              setIwfNewAthleteFormMap(prev => ({ ...prev, [cardKey]: defaultForm }));
                                            }
                                          }}
                                          className={`px-2 py-1 rounded text-[10px] font-semibold border transition flex items-center gap-1 ${activeMode === 'split_new'
                                              ? 'bg-indigo-700 dark:bg-indigo-600 text-white border-indigo-500 shadow-sm'
                                              : 'bg-app-primary dark:bg-white/[0.03] hover:bg-app-tertiary text-indigo-800 dark:text-indigo-400 border-app-primary'
                                            }`}
                                          title="Create a new athlete row in iwf_lifters and reassign this meet result to that new profile"
                                        >
                                          <UserPlus className="w-3 h-3" />
                                          <span>Split to New Athlete</span>
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => {
                                            setIwfRepairModeMap(prev => ({
                                              ...prev,
                                              [cardKey]: prev[cardKey] === 'reassign_existing' ? null : 'reassign_existing'
                                            }));
                                          }}
                                          className={`px-2 py-1 rounded text-[10px] font-semibold border transition flex items-center gap-1 ${activeMode === 'reassign_existing'
                                              ? 'bg-sky-700 dark:bg-sky-600 text-white border-sky-500 shadow-sm'
                                              : 'bg-app-primary dark:bg-white/[0.03] hover:bg-app-tertiary text-sky-800 dark:text-sky-400 border-app-primary'
                                            }`}
                                          title="Reassign this meet result to an existing db_lifter_id in iwf_lifters"
                                        >
                                          <GitFork className="w-3 h-3" />
                                          <span>Reassign to Existing Athlete</span>
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isActing}
                                          onClick={() => {
                                            handleResolve(item.id, 'APPROVED', undefined, {
                                              repair_action: 'SCORECARD_PURGED',
                                              db_result_id: sc.db_result_id,
                                              purge_result_id: sc.db_result_id
                                            });
                                          }}
                                          className="px-2 py-1 rounded text-[10px] font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:hover:bg-rose-900/80 dark:text-rose-300 dark:border-rose-800/60 transition flex items-center gap-1 ml-auto"
                                          title="Delete this erroneous meet result from iwf_meet_results (stores a full backup snapshot in evidence for 1-click undo)"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                          <span>Delete Result</span>
                                        </button>
                                      </div>

                                      {/* Mode 1: Split to New IWF Athlete Form */}
                                      {activeMode === 'split_new' && (
                                        <div className="p-2.5 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2 text-[11px]">
                                          <div className="font-semibold text-indigo-800 dark:text-indigo-400">
                                            Provision New IWF Lifter (<code className="text-[10px]">iwf_lifters</code>) &amp; Reassign Result #{sc.db_result_id}
                                          </div>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            <div>
                                              <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">Athlete Name (Firstname LASTNAME)</label>
                                              <input
                                                type="text"
                                                value={formState.athlete_name}
                                                onChange={(e) => setIwfNewAthleteFormMap(prev => ({
                                                  ...prev,
                                                  [cardKey]: { ...formState, athlete_name: e.target.value }
                                                }))}
                                                className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                              />
                                            </div>
                                            <div className="grid grid-cols-2 gap-1.5">
                                              <div>
                                                <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">Gender</label>
                                                <select
                                                  value={formState.gender}
                                                  onChange={(e) => setIwfNewAthleteFormMap(prev => ({
                                                    ...prev,
                                                    [cardKey]: { ...formState, gender: e.target.value }
                                                  }))}
                                                  className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                                >
                                                  <option value="M">M (Men)</option>
                                                  <option value="F">F (Women)</option>
                                                </select>
                                              </div>
                                              <div>
                                                <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">Birth Year</label>
                                                <input
                                                  type="number"
                                                  placeholder="e.g. 1989"
                                                  value={formState.birth_year}
                                                  onChange={(e) => setIwfNewAthleteFormMap(prev => ({
                                                    ...prev,
                                                    [cardKey]: { ...formState, birth_year: e.target.value }
                                                  }))}
                                                  className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                                />
                                              </div>
                                            </div>
                                            <div className="grid grid-cols-2 gap-1.5">
                                              <div>
                                                <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">Country Code (3-Letter)</label>
                                                <input
                                                  type="text"
                                                  maxLength={3}
                                                  placeholder="e.g. MYA"
                                                  value={formState.country_code}
                                                  onChange={(e) => setIwfNewAthleteFormMap(prev => ({
                                                    ...prev,
                                                    [cardKey]: { ...formState, country_code: e.target.value.toUpperCase() }
                                                  }))}
                                                  className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                                />
                                              </div>
                                              <div>
                                                <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">IWF Lifter ID (Optional)</label>
                                                <input
                                                  type="number"
                                                  placeholder="Leave blank if unindexed"
                                                  value={formState.iwf_lifter_id}
                                                  onChange={(e) => setIwfNewAthleteFormMap(prev => ({
                                                    ...prev,
                                                    [cardKey]: { ...formState, iwf_lifter_id: e.target.value }
                                                  }))}
                                                  className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                                />
                                              </div>
                                            </div>
                                            <div>
                                              <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">Country Name</label>
                                              <input
                                                type="text"
                                                placeholder="e.g. Myanmar"
                                                value={formState.country_name}
                                                onChange={(e) => setIwfNewAthleteFormMap(prev => ({
                                                  ...prev,
                                                  [cardKey]: { ...formState, country_name: e.target.value }
                                                }))}
                                                className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                              />
                                            </div>
                                          </div>
                                          <div className="flex items-center justify-end gap-2 pt-1">
                                            <button
                                              type="button"
                                              onClick={() => setIwfRepairModeMap(prev => ({ ...prev, [cardKey]: null }))}
                                              className="px-2.5 py-1 rounded text-[10px] bg-app-secondary border border-app-primary text-app-secondary hover:bg-app-surface hover:text-app-primary"
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isActing || !formState.athlete_name.trim()}
                                              onClick={() => {
                                                handleResolve(item.id, 'APPROVED', undefined, {
                                                  repair_action: 'NEW_ATHLETE_CREATED',
                                                  db_result_id: sc.db_result_id,
                                                  new_athlete_profile: {
                                                    athlete_name: formState.athlete_name.trim(),
                                                    gender: formState.gender,
                                                    country_code: formState.country_code.trim(),
                                                    country_name: formState.country_name.trim(),
                                                    birth_year: formState.birth_year ? Number(formState.birth_year) : null,
                                                    iwf_lifter_id: formState.iwf_lifter_id ? Number(formState.iwf_lifter_id) : null
                                                  }
                                                });
                                              }}
                                              className="px-2.5 py-1 rounded text-[10px] font-semibold bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-white shadow disabled:opacity-50"
                                            >
                                              Create Profile &amp; Reassign Result
                                            </button>
                                          </div>
                                        </div>
                                      )}

                                      {/* Mode 2: Reassign to Existing IWF Athlete */}
                                      {activeMode === 'reassign_existing' && (
                                        <div className="p-2.5 rounded-lg bg-app-primary dark:bg-white/[0.03] border border-app-primary dark:border-white/5 space-y-2 text-[11px]">
                                          <div className="font-semibold text-sky-800 dark:text-sky-400">
                                            Reassign Result #{sc.db_result_id} to Existing IWF Profile in <code className="text-[10px]">iwf_lifters</code>
                                          </div>
                                          {allLifters.length > 1 && (
                                            <div>
                                              <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">Select Discovered Candidate Lifter</label>
                                              <select
                                                value={reassignTarget}
                                                onChange={(e) => setIwfReassignTargetMap(prev => ({ ...prev, [cardKey]: e.target.value }))}
                                                className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                              >
                                                <option value="">-- Choose candidate or enter DB Lifter ID below --</option>
                                                {allLifters.map((l: any, pIdx: number) => (
                                                  <option key={l.db_lifter_id} value={String(l.db_lifter_id)}>
                                                    Person {pIdx + 1}: {l.athlete_name} ({l.birth_year ? `b. ${l.birth_year} • ` : ''}DB #{l.db_lifter_id} in iwf_lifters{l.iwf_lifter_id ? ` • IWF #${l.iwf_lifter_id}` : ''}{l.country_code ? ` • ${l.country_code}` : ''})
                                                  </option>
                                                ))}
                                              </select>
                                            </div>
                                          )}
                                          <div>
                                            <label className="block text-[10px] text-app-tertiary dark:text-app-muted mb-0.5">Target <code className="text-[10px]">db_lifter_id</code> in <code className="text-[10px]">iwf_lifters</code></label>
                                            <input
                                              type="text"
                                              inputMode="numeric"
                                              pattern="[0-9]*"
                                              placeholder="Enter target db_lifter_id (e.g. 45683)"
                                              value={reassignTarget}
                                              onChange={(e) => setIwfReassignTargetMap(prev => ({ ...prev, [cardKey]: e.target.value }))}
                                              className="w-full px-2 py-1 rounded bg-app-secondary border border-app-primary text-app-primary text-[11px]"
                                            />
                                          </div>
                                          <div className="flex items-center justify-end gap-2 pt-1">
                                            <button
                                              type="button"
                                              onClick={() => setIwfRepairModeMap(prev => ({ ...prev, [cardKey]: null }))}
                                              className="px-2.5 py-1 rounded text-[10px] bg-app-secondary border border-app-primary text-app-secondary hover:bg-app-surface hover:text-app-primary"
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isActing || !reassignTarget.trim()}
                                              onClick={() => {
                                                handleResolve(item.id, 'APPROVED', undefined, {
                                                  repair_action: 'SCORECARD_REASSIGNED',
                                                  db_result_id: sc.db_result_id,
                                                  target_db_lifter_id: Number(reassignTarget)
                                                });
                                              }}
                                              className="px-2.5 py-1 rounded text-[10px] font-semibold bg-sky-700 dark:bg-sky-600 hover:bg-sky-800 dark:hover:bg-sky-500 text-white shadow disabled:opacity-50"
                                            >
                                              Confirm Result Reassignment
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {scorecards.length === 0 && (
                        <div className="p-4 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 text-center space-y-1">
                          <div className="text-xs font-semibold text-amber-800 dark:text-amber-400">No active competition results found in database for Meet #{dbMeetId || 'Unknown'}</div>
                          <p className="text-[11px] text-app-secondary">
                            The staged review ticket is associated with {meetName ? `"${meetName}" (Meet #${dbMeetId})` : `Meet #${dbMeetId}`}, but no matching results currently exist in <code className="text-app-primary">iwf_meet_results</code>. You can dismiss this flag below, or execute a targeted re-scrape if this competition has not yet been ingested.
                          </p>
                        </div>
                      )}

                      {/* Authoritative Bottom Decision & Action Bar */}
                      {item.status === 'PENDING' && (() => {
                        const distinctAssignedLifters = Array.from(new Set(scorecards.map((sc: any) => sc.db_lifter_id).filter(Boolean)));
                        const hasMultipleLifters = distinctAssignedLifters.length > 1;

                        return (
                          <div className="mt-4 p-3 bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 rounded-xl flex items-center justify-between gap-3 flex-wrap">
                            <div className="text-xs text-app-secondary">
                              <span className="font-semibold text-app-primary">Administrative Decision:</span>{' '}
                              {scorecards.length === 0 ? (
                                <span>
                                  No competition results exist in the live database for Meet #{dbMeetId || 'Unknown'}. You can dismiss this review item with zero database modifications.
                                </span>
                              ) : isHomonymDisambiguation ? (
                                <span>
                                  The result in Event #{iwfMeetId || dbMeetId} is currently attributed to Database Lifter #{distinctAssignedLifters[0] || dbLifterId} ({athleteName}). Confirming verifies this result belongs to this athlete profile with zero database modifications.
                                </span>
                              ) : hasMultipleLifters ? (
                                <span>
                                  Results are split across <strong>{distinctAssignedLifters.length} distinct athlete profiles</strong>: {distinctAssignedLifters.map(id => {
                                    const pInfo = lifterPersonMap.get(id);
                                    return `Person ${pInfo?.personIndex || '?'} (${pInfo?.lifterName || athleteName}${pInfo?.birthYear ? `, b. ${pInfo.birthYear}` : ''} • DB #${id})`;
                                  }).join(' and ')}. Confirming separate athletes keeps them on their respective profiles with zero database modifications.
                                </span>
                              ) : (
                                <span>
                                  All results are currently attributed to a single profile (<strong>db_lifter_id: {distinctAssignedLifters[0] || dbLifterId}</strong>). Confirming preserves dual-entry results with zero database modifications.
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                disabled={isActing}
                                onClick={() => handleResolve(item.id, 'REJECTED')}
                                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-app-primary bg-app-secondary hover:bg-app-surface text-app-secondary hover:text-rose-900 dark:hover:text-rose-400 transition flex items-center gap-1.5 disabled:opacity-50"
                                title="Dismisses this review item and leaves all database records untouched"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Dismiss Flag (Leave Database Unchanged)</span>
                              </button>
                              {scorecards.length > 0 && (
                                <button
                                  type="button"
                                  disabled={isActing}
                                  onClick={() => handleConfirmVerified(item)}
                                  className="px-4 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition flex items-center gap-1.5 shadow-md shadow-emerald-950/50 disabled:opacity-50"
                                  title={isHomonymDisambiguation
                                    ? "Confirms that this competition result belongs to this athlete profile and marks item resolved with zero database modifications"
                                    : hasMultipleLifters
                                      ? "Confirms that these results belong to distinct individuals and preserves their separate profiles with zero database modifications"
                                      : "Confirms both distinct meet results belong to this single athlete and marks item resolved with zero database modifications"
                                  }
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>
                                    {isHomonymDisambiguation
                                      ? 'Confirm Correct Attribution (0 Database Changes)'
                                      : hasMultipleLifters
                                        ? 'Confirm Separate Athletes (0 Database Changes)'
                                        : 'Confirm Dual Entry (Same Athlete — 0 Database Changes)'}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* Expandable "Evidence & Reason" Drawer */}
                <div className="pt-1 border-t border-app-primary">
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.id)}
                    className="flex items-center gap-1.5 text-[11px] font-medium text-app-tertiary hover:text-app-primary transition"
                  >
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>{isExpanded ? 'Hide Evidence & Breakdown' : 'Show Evidence & Breakdown'}</span>
                  </button>

                  {isExpanded && (
                    <div className="mt-2.5 p-3 rounded-xl bg-app-primary dark:bg-white/[0.02] border border-app-primary dark:border-white/5 space-y-2 text-xs">
                      {/* Score Breakdown (if present) */}
                      {ev.score_breakdown && (
                        <div className="space-y-1">
                          <span className="text-[10px] font-semibold text-app-tertiary dark:text-app-muted uppercase">Score Factors</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {ev.score_breakdown.map((b: string, bIdx: number) => (
                              <span key={bIdx} className="px-2 py-0.5 rounded text-[10px] bg-app-secondary border border-app-primary text-app-secondary">
                                {b}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Unassigned Competitions in split plan */}
                      {ev.split_plan?.unidentifiedCompetitions?.length > 0 && (
                        <div className="p-2.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-500/30 rounded-lg text-amber-800 dark:text-amber-300 space-y-1">
                          <span className="font-semibold text-[11px] text-amber-800 dark:text-amber-400">
                            Unassigned Scorecards ({ev.split_plan.unidentifiedCompetitions.length})
                          </span>
                          <div className="space-y-1 max-h-32 overflow-y-auto">
                            {ev.split_plan.unidentifiedCompetitions.map((un: any, uIdx: number) => (
                              <div key={uIdx} className="text-[10px] text-app-secondary flex items-center justify-between border-t border-amber-500/20 pt-1">
                                <span className="flex items-center gap-1.5">
                                  <Link href={`/meet/${un.meet_id}`} target="_blank" className="text-sky-800 dark:text-sky-400 hover:underline font-semibold">
                                    Meet #{un.meet_id}
                                  </Link>
                                  <span>({formatDisplayDate(un.date)}) • {un.age_category || ''} {un.weight_class || ''}</span>
                                </span>
                                {un.sport80Url && (
                                  <a href={un.sport80Url} target="_blank" rel="noopener noreferrer" className="text-sky-800 dark:text-sky-400 hover:underline flex items-center gap-0.5">
                                    Sport80 <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Admin Notes attached */}
                      {ev.issue_ticket_number && (
                        <>
                          <span>•</span>
                          {onOpenTicket ? (
                            <button
                              type="button"
                              onClick={() => onOpenTicket(String(ev.issue_ticket_number))}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-semibold transition cursor-pointer"
                              title={`Open User Issue Ticket ${ev.issue_ticket_number}`}
                            >
                              <span>Ticket {String(ev.issue_ticket_number)}</span>
                            </button>
                          ) : (
                            <Link
                              href={`/admin/review?tab=issue_tickets&search=${encodeURIComponent(String(ev.issue_ticket_number))}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-semibold transition"
                            >
                              <span>Ticket {String(ev.issue_ticket_number)}</span>
                            </Link>
                          )}
                        </>
                      )}
                      {ev.admin_notes && (
                        <div className="p-2 bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-500/30 rounded-lg text-indigo-800 dark:text-indigo-300 text-[11px]">
                          <strong>Admin Review Note:</strong> {ev.admin_notes}
                        </div>
                      )}

                      {/* Raw Evidence Inspector */}
                      <details className="text-[10px] text-app-tertiary dark:text-app-muted cursor-pointer pt-1">
                        <summary className="hover:text-app-primary">View Raw Evidence JSON</summary>
                        <pre className="mt-1 p-2 bg-app-secondary rounded border border-app-primary overflow-x-auto text-[10px] text-app-secondary font-mono">
                          {JSON.stringify(ev, null, 2)}
                        </pre>
                      </details>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 8. Pagination Controls */}
      {!loading && (page > 1 || hasMore || totalItems > limit) && (
        <div className="p-3 bg-app-secondary border border-app-primary rounded-xl flex items-center justify-between text-xs text-app-secondary shadow-sm">
          <div>
            {loadedOnPageCount > 0 && items.length < loadedOnPageCount ? (
              <>
                Showing <strong className="text-app-primary">{items.length}</strong> of {loadedOnPageCount} loaded on Page {page} •{' '}
                <strong className="text-app-primary">{totalItems.toLocaleString()}</strong> remaining
              </>
            ) : (
              <>
                Showing <strong className="text-app-primary">{items.length}</strong> {items.length === 1 ? 'item' : 'items'} on Page {page} •{' '}
                <strong className="text-app-primary">{totalItems.toLocaleString()}</strong> total
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-2.5 py-1 rounded-lg border border-app-primary bg-app-primary dark:bg-white/[0.03] hover:bg-app-tertiary text-app-secondary hover:text-app-primary transition disabled:opacity-40 flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Previous</span>
            </button>
            <span className="px-2 font-mono text-[11px] text-app-primary">
              Page {page} of {Math.max(page, totalPages)}
            </span>
            <button
              onClick={() => {
                if (!hasMore || !nextCursor) return;
                cursorStackRef.current = [...cursorStackRef.current.slice(0, page), nextCursor];
                setPage((p) => p + 1);
              }}
              disabled={!hasMore || !nextCursor}
              className="px-2.5 py-1 rounded-lg border border-app-primary bg-app-primary dark:bg-white/[0.03] hover:bg-app-tertiary text-app-secondary hover:text-app-primary transition disabled:opacity-40 flex items-center gap-1"
            >
              <span>Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Batch-Matched Uncertain Cross-Federation Candidates (60-79% from Run Matching Batch) */}
      {activeCategory === 'cross_federation' && (
        <AmbiguousReviewQueue
          searchQuery={searchQuery}
          selectedStatus={selectedStatus}
          refreshTrigger={crossFedRefreshTick}
          onActionComplete={() => fetchData()}
          hideWhenEmpty
        />
      )}

      {/* 9. Reviewer Notes Modal */}
      {noteModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="card-primary border border-app-primary rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-app-primary flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-indigo-800 dark:text-indigo-400" />
                Reviewer Notes
              </h4>
              <button
                onClick={() => setNoteModalItem(null)}
                className="text-app-tertiary dark:text-app-muted hover:text-app-primary"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-app-secondary">
              Attach administrative rationale or context to <strong>{noteModalItem.title}</strong>:
            </p>
            <p className="text-[11px] text-app-tertiary dark:text-app-muted">
              Saving a note only attaches context to this card — it will not approve or reject the item.
            </p>

            <textarea
              value={modalNotesText}
              onChange={(e) => setModalNotesText(e.target.value)}
              disabled={isSavingNote}
              placeholder="e.g. Verified via official Sport80 rankings and birth year correlation..."
              className="w-full h-24 p-2.5 rounded-xl bg-app-secondary border border-app-primary text-xs text-app-primary placeholder:text-app-tertiary focus:outline-none focus:border-indigo-500 disabled:opacity-50"
            />

            {noteModalError && (
              <p className="text-xs text-rose-800 dark:text-rose-400">{noteModalError}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setNoteModalItem(null)}
                disabled={isSavingNote}
                className="px-3 py-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-xs text-app-secondary hover:text-app-primary transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={() => handleSaveNotes(noteModalItem.id, modalNotesText)}
                disabled={isSavingNote}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-700 dark:bg-indigo-600 hover:bg-indigo-800 dark:hover:bg-indigo-500 text-xs font-semibold text-white transition shadow disabled:opacity-50"
              >
                {isSavingNote ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 10. Clean Partition Batch Reconciliation Audit Modal */}
      {isAuditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="card-primary border border-app-primary rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 border-b border-app-primary flex items-center justify-between bg-app-primary dark:bg-white/[0.02]">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-800 dark:text-emerald-400">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-app-primary flex items-center gap-2">
                    Batch Resolution: Zero-Conflict Identity Splits
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30">
                      0 Flagged Competitions
                    </span>
                  </h3>
                  <p className="text-[11px] text-app-tertiary dark:text-app-muted">
                    Audit and approve shared-name athlete groups where 100% of competitions are already linked to official USA Weightlifting membership numbers.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsAuditModalOpen(false)}
                className="p-1 rounded-lg text-app-tertiary dark:text-app-muted hover:text-app-primary hover:bg-app-surface transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Controls Bar */}
            <div className="p-3 border-b border-app-primary bg-app-primary dark:bg-white/[0.02] flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="relative flex items-center w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-app-tertiary dark:text-app-muted absolute left-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={auditFilterText}
                  onChange={(e) => setAuditFilterText(e.target.value)}
                  placeholder="Filter clean items by name or member #..."
                  className="w-full pl-8 pr-3 py-1.5 bg-app-secondary border border-app-primary rounded-lg text-xs text-app-primary placeholder:text-app-tertiary focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center gap-2 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => {
                    const allIds = new Set(auditItems.map((i: any) => i.id));
                    setSelectedAuditIds(allIds);
                  }}
                  className="px-2.5 py-1 rounded text-[11px] font-medium bg-app-secondary hover:bg-app-surface text-app-secondary border border-app-primary transition"
                >
                  Select All ({auditItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedAuditIds(new Set())}
                  className="px-2.5 py-1 rounded text-[11px] font-medium bg-app-secondary hover:bg-app-surface text-app-secondary border border-app-primary transition"
                >
                  Deselect All
                </button>
                <span className="text-xs text-app-tertiary dark:text-app-muted ml-2">
                  Selected: <strong className="text-emerald-800 dark:text-emerald-500">{selectedAuditIds.size}</strong> of {auditItems.length}
                </span>
              </div>
            </div>

            {/* Modal Table Content */}
            <div className="flex-1 overflow-y-auto p-4">
              {auditLoading ? (
                <div className="py-16 text-center text-app-tertiary dark:text-app-muted space-y-2">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-emerald-800 dark:text-emerald-500" />
                  <p className="text-xs">Loading candidate profiles from live database...</p>
                </div>
              ) : auditItems.length === 0 ? (
                <div className="py-16 text-center text-app-tertiary dark:text-app-muted space-y-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-800 dark:text-emerald-500 mx-auto" />
                  <p className="text-xs font-semibold text-app-primary">No zero-conflict identity splits pending</p>
                  <p className="text-[11px] text-app-tertiary dark:text-app-muted">All pending homonym splits currently contain competitions flagged for review.</p>
                </div>
              ) : (
                <div className="border border-app-primary rounded-xl overflow-hidden shadow-sm">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-app-primary dark:bg-white/[0.03] border-b border-app-primary text-[11px] text-app-tertiary dark:text-app-muted font-semibold uppercase tracking-wider">
                        <th className="py-2.5 px-3 w-10 text-center">
                          <input
                            type="checkbox"
                            checked={auditItems.length > 0 && selectedAuditIds.size === auditItems.length}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedAuditIds(new Set(auditItems.map((i: any) => i.id)));
                              } else {
                                setSelectedAuditIds(new Set());
                              }
                            }}
                            className="rounded border-app-primary bg-app-secondary text-indigo-800 dark:text-indigo-600 focus:ring-0 focus:ring-offset-0 cursor-pointer"
                          />
                        </th>
                        <th className="py-2.5 px-3">Athlete Name & Title</th>
                        <th className="py-2.5 px-3 text-center">Candidates</th>
                        <th className="py-2.5 px-3 text-center">Total Meets</th>
                        <th className="py-2.5 px-3">Member Numbers</th>
                        <th className="py-2.5 px-3 text-right">Staged Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[color:var(--border-primary)] bg-app-secondary">
                      {auditItems
                        .filter((item) => {
                          if (!auditFilterText) return true;
                          const q = auditFilterText.toLowerCase();
                          return (
                            (item.athlete_name && item.athlete_name.toLowerCase().includes(q)) ||
                            (item.title && item.title.toLowerCase().includes(q)) ||
                            (item.membership_numbers && item.membership_numbers.some((m: string) => String(m).includes(q)))
                          );
                        })
                        .map((item) => {
                          const isSelected = selectedAuditIds.has(item.id);
                          return (
                            <tr
                              key={item.id}
                              onClick={() => {
                                setSelectedAuditIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(item.id)) next.delete(item.id);
                                  else next.add(item.id);
                                  return next;
                                });
                              }}
                              className={`cursor-pointer transition ${isSelected ? 'bg-indigo-50 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-950/40' : 'hover:bg-app-surface'
                                }`}
                            >
                              <td className="py-2 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {
                                    setSelectedAuditIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(item.id)) next.delete(item.id);
                                      else next.add(item.id);
                                      return next;
                                    });
                                  }}
                                  className="rounded border-app-primary bg-app-secondary text-indigo-800 dark:text-indigo-600 focus:ring-0 focus:ring-offset-0 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-semibold text-app-primary">{item.athlete_name || item.title}</div>
                                <div className="text-[10px] text-app-tertiary dark:text-app-muted font-mono">{item.id.slice(0, 8)}...</div>
                              </td>
                              <td className="py-2 px-3 text-center">
                                <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-500/10 dark:text-indigo-300 dark:border-indigo-500/20">
                                  {item.candidate_count} Athletes
                                </span>
                              </td>
                              <td className="py-2 px-3 text-center font-mono text-app-secondary">
                                {item.total_competitions}
                              </td>
                              <td className="py-2 px-3 text-[11px] text-app-tertiary dark:text-app-muted font-mono">
                                {item.membership_numbers?.join(', ') || '—'}
                              </td>
                              <td className="py-2 px-3 text-right text-[11px] text-app-tertiary dark:text-app-muted">
                                {formatEasternDateTime(item.created_at)}
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-app-primary bg-app-primary dark:bg-white/[0.02] flex items-center justify-between gap-3">
              <div className="text-xs text-app-tertiary dark:text-app-muted">
                <span>Total Zero-Conflict: <strong className="text-app-primary">{auditItems.length}</strong></span>
                <span className="mx-2">•</span>
                <span>Selected: <strong className="text-emerald-800 dark:text-emerald-500">{selectedAuditIds.size}</strong></span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsAuditModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-xs text-app-secondary hover:text-app-primary transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleBatchApprove}
                  disabled={auditActing || selectedAuditIds.size === 0}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 dark:bg-emerald-600 hover:bg-emerald-800 dark:hover:bg-emerald-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-50"
                >
                  {auditActing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>Approve Selected ({selectedAuditIds.size} Items)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inspect Approved Homonym Splits Modal */}
      {isApprovedModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsApprovedModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-2xl card-primary border border-app-primary shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 border-b border-app-primary flex items-start justify-between gap-3 bg-app-primary dark:bg-white/[0.02]">
              <div>
                <h3 className="text-sm font-bold text-app-primary flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-purple-800 dark:text-purple-400" />
                  <span>Approved Shared-Name Splits Waiting to Apply ({approvedModalItems.length})</span>
                </h3>
                <p className="text-[11px] text-app-secondary mt-0.5">
                  These are the exact tickets that Step 3 (Apply to Database) will execute. Revert any ticket to Pending if you do not want it applied yet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsApprovedModalOpen(false)}
                className="p-1.5 rounded-lg text-app-tertiary dark:text-app-muted hover:text-app-primary hover:bg-app-surface transition cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {approvedModalError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-800 dark:text-rose-300 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{approvedModalError}</span>
                </div>
              )}

              {approvedModalLoading ? (
                <div className="py-12 text-center text-app-secondary text-xs space-y-2">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto text-purple-800 dark:text-purple-400" />
                  <div>Loading approved shared-name tickets...</div>
                </div>
              ) : approvedModalItems.length === 0 ? (
                <div className="py-12 text-center text-app-tertiary dark:text-app-muted text-xs">
                  No Approved shared-name tickets are currently waiting to apply.
                </div>
              ) : (
                <div className="rounded-xl border border-app-primary overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-app-primary dark:bg-white/[0.03] text-[10px] uppercase tracking-wider text-app-tertiary dark:text-app-muted border-b border-app-primary">
                      <tr>
                        <th className="py-2.5 px-3">Athlete / Ticket</th>
                        <th className="py-2.5 px-3">Sport80 Check</th>
                        <th className="py-2.5 px-3">Approved By &amp; When (ET)</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[color:var(--border-primary)] bg-app-secondary">
                      {approvedModalItems.map((item) => {
                        const s80 = item.sport80_status;
                        let badgeClass = 'bg-app-primary dark:bg-white/5 text-app-tertiary dark:text-app-muted border-app-primary';
                        let badgeText = 'Not Sport80-Checked';
                        if (s80 === 'VERIFIED_NO_CHANGES_NEEDED') {
                          badgeClass = 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/30';
                          badgeText = 'Verified: No Changes';
                        } else if (s80 === 'VERIFIED_COMPLETE') {
                          badgeClass = 'bg-sky-500/10 text-sky-800 dark:text-sky-300 border-sky-500/30';
                          badgeText = `Verified: Moves Ready${typeof item.reassignments_count === 'number' ? ` (${item.reassignments_count})` : ''}`;
                        } else if (s80 === 'PARTIAL') {
                          badgeClass = 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30';
                          badgeText = 'Partial Match';
                        } else if (s80) {
                          badgeText = s80;
                        }

                        return (
                          <tr key={item.id} className="hover:bg-app-surface transition">
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-app-primary">{item.title}</div>
                              <div className="text-[10px] text-app-tertiary dark:text-app-muted font-mono">
                                ID: {String(item.id).slice(0, 8)}...
                              </div>
                              {item.admin_notes && (
                                <div className="text-[11px] text-indigo-800 dark:text-indigo-300 mt-1">
                                  Note: {item.admin_notes}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold border ${badgeClass}`}>
                                {badgeText}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-[11px] text-app-secondary">
                              <div>{item.resolved_by || 'Admin (unspecified)'}</div>
                              <div className="text-[10px] text-app-tertiary dark:text-app-muted">
                                {item.resolved_at ? formatEasternDateTime(item.resolved_at) : `Staged: ${formatEasternDateTime(item.created_at)}`}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleRevertApprovedFromModal(item.id)}
                                disabled={revertingApprovedId === item.id}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30 transition inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                              >
                                {revertingApprovedId === item.id ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <RotateCcw className="w-3 h-3" />
                                )}
                                <span>Revert to Pending</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-app-primary bg-app-primary dark:bg-white/[0.02] flex items-center justify-between gap-3">
              <div className="text-xs text-app-tertiary dark:text-app-muted">
                Queued for Step 3: <strong className="text-app-primary">{approvedModalItems.length}</strong> ticket(s)
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsApprovedModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-surface text-xs text-app-secondary hover:text-app-primary transition cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsApprovedModalOpen(false);
                    handleExecuteApprovedSplits();
                  }}
                  disabled={approvedModalItems.length === 0 || isExecutingApproved || isVerifyingSport80}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-purple-700 dark:bg-purple-600 hover:bg-purple-800 dark:hover:bg-purple-500 text-white transition flex items-center gap-1.5 shadow disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Apply Approved Splits ({approvedModalItems.length})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {reviewNameEditorTarget && (
        <AthleteNameOverridesModal
          open={true}
          onClose={() => setReviewNameEditorTarget(null)}
          source={reviewNameEditorTarget.source}
          entityId={reviewNameEditorTarget.entityId}
          currentDisplayName={reviewNameEditorTarget.currentDisplayName}
          defaultReason={reviewNameEditorTarget.defaultReason}
          reviewId={reviewNameEditorTarget.reviewId}
          onSaved={() => {
            fetchData();
          }}
        />
      )}
    </div>
  );
}
