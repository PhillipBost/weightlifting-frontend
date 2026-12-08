'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  ANNOTATION_TYPE_META,
  DATA_CORRECTION_ISSUE_OPTIONS,
  formatEasternTimestamp,
  ISSUE_CATEGORY_LABELS,
  TICKET_STATUS_META,
  TICKET_STATUS_VALUES,
  type AdminTicketCounts,
  type AdminTicketRecord,
  type AnnotationType,
  type PublicRecordAnnotation,
  type TicketItemRecord,
  type TicketStatus,
} from '@/lib/reporting/types';
import { getDataSourceConfig, listKnownDataSources } from '@/lib/reporting/sources';

interface IssueTicketsQueueProps {
  onCountChange?: (activeCount: number) => void;
}

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: 'active', label: 'Active' },
  { key: 'open', label: 'Open' },
  { key: 'under_review', label: 'Under Review' },
  { key: 'needs_info', label: 'Needs Info' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'verified_no_change', label: 'Verified (No Change)' },
  { key: 'all', label: 'All' },
];

export function IssueTicketsQueue({ onCountChange }: IssueTicketsQueueProps) {
  const [tickets, setTickets] = useState<AdminTicketRecord[]>([]);
  const [counts, setCounts] = useState<AdminTicketCounts>({
    open: 0,
    under_review: 0,
    needs_info: 0,
    resolved: 0,
    verified_no_change: 0,
    active_total: 0,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>('active');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Per-ticket draft triage state
  const [drafts, setDrafts] = useState<
    Record<
      string,
      {
        status: TicketStatus;
        admin_internal_notes: string;
        public_resolution_note: string;
      }
    >
  >({});
  const [savingTicketId, setSavingTicketId] = useState<string | null>(null);
  const [savedToastId, setSavedToastId] = useState<string | null>(null);
  const [annotatingKey, setAnnotatingKey] = useState<string | null>(null);

  // Per-ticket opt-in page disclosure notice composer
  const [bannerComposer, setBannerComposer] = useState<
    Record<
      string,
      {
        open: boolean;
        annotationType: AnnotationType;
        targetPage: 'reported_page' | 'associated_meet' | 'both';
        associatedMeetId: string;
        associatedMeetSource: string;
        message: string;
      }
    >
  >({});

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        status: statusFilter,
        data_source: sourceFilter,
        category: categoryFilter,
        limit: '50',
      });
      if (searchQuery.trim()) {
        params.set('search', searchQuery.trim());
      }
      const res = await fetch(`/api/admin/tickets?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to load issue tickets.');
      }

      const list: AdminTicketRecord[] = data.tickets || [];
      setTickets(list);
      if (data.counts) {
        setCounts(data.counts);
        onCountChange?.(data.counts.active_total);
      }

      setDrafts((prev) => {
        const next = { ...prev };
        for (const t of list) {
          next[t.id] = {
            status: t.status,
            admin_internal_notes: t.admin_internal_notes || '',
            public_resolution_note: t.public_resolution_note || '',
          };
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tickets.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, sourceFilter, categoryFilter, searchQuery, onCountChange]);

  useEffect(() => {
    fetchTickets();
  }, [fetchTickets]);

  const handleSaveTicket = async (ticketId: string) => {
    const draft = drafts[ticketId];
    if (!draft) return;

    setSavingTicketId(ticketId);
    try {
      const res = await fetch('/api/admin/tickets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticket_id: ticketId,
          status: draft.status,
          admin_internal_notes: draft.admin_internal_notes,
          public_resolution_note: draft.public_resolution_note,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update ticket.');
      }

      const updated: AdminTicketRecord = data.ticket;
      setTickets((prev) =>
        prev.map((t) => (t.id === ticketId ? updated : t))
      );
      if (data.counts) {
        setCounts(data.counts);
        onCountChange?.(data.counts.active_total);
      }
      setSavedToastId(ticketId);
      setTimeout(() => {
        setSavedToastId((curr) => (curr === ticketId ? null : curr));
      }, 2500);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save ticket.');
    } finally {
      setSavingTicketId(null);
    }
  };

  const findActiveItemAnnotation = (
    ticket: AdminTicketRecord,
    item: TicketItemRecord
  ): PublicRecordAnnotation | undefined => {
    if (!item.target_entity_id) return undefined;
    const targetEntityType =
      item.target_entity_type === 'competition_result'
        ? 'competition_result'
        : ticket.page_entity_type;
    return ticket.annotations.find(
      (a) =>
        a.is_active &&
        a.annotation_type === 'under_review' &&
        a.data_source === item.target_data_source &&
        a.entity_type === targetEntityType &&
        a.entity_id === item.target_entity_id
    );
  };

  const handleToggleItemUnderReview = async (
    ticket: AdminTicketRecord,
    item: TicketItemRecord
  ) => {
    if (!item.target_entity_id) return;
    const key = `${ticket.id}:${item.id}`;
    setAnnotatingKey(key);
    try {
      const existing = findActiveItemAnnotation(ticket, item);

      if (existing) {
        const res = await fetch('/api/admin/annotations', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: existing.id, is_active: false }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Failed to deactivate badge.');
        }
        setTickets((prev) =>
          prev.map((t) =>
            t.id === ticket.id
              ? {
                  ...t,
                  annotations: t.annotations.map((a) =>
                    a.id === existing.id ? data.annotation : a
                  ),
                }
              : t
          )
        );
      } else {
        const isResult = item.target_entity_type === 'competition_result';
        const snapshotMeetId = item.target_snapshot?.meet_id
          ? String(item.target_snapshot.meet_id).trim()
          : '';
        const parentMeetId =
          isResult && snapshotMeetId
            ? snapshotMeetId
            : isResult && ticket.page_entity_type === 'meet'
              ? ticket.page_entity_id
              : '';

        const res = await fetch('/api/admin/annotations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ticket_id: ticket.id,
            data_source: item.target_data_source,
            entity_type: isResult ? 'competition_result' : ticket.page_entity_type,
            entity_id: item.target_entity_id,
            // Auto-populate parent tuple for Meet-page single GET query optimization
            parent_data_source: parentMeetId ? item.target_data_source : null,
            parent_entity_type: parentMeetId ? 'meet' : null,
            parent_entity_id: parentMeetId || null,
            annotation_type: 'under_review',
            display_scope: isResult ? 'inline' : 'page_banner',
            public_message: `${ANNOTATION_TYPE_META.under_review.defaultMessage} (Reference ${ticket.ticket_number})`,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Failed to publish badge.');
        }
        setTickets((prev) =>
          prev.map((t) =>
            t.id === ticket.id
              ? { ...t, annotations: [data.annotation, ...t.annotations] }
              : t
          )
        );
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Annotation update failed.');
    } finally {
      setAnnotatingKey(null);
    }
  };

  const handleToggleAnnotationActive = async (
    ticketId: string,
    ann: PublicRecordAnnotation
  ) => {
    setAnnotatingKey(`ann:${ann.id}`);
    try {
      const res = await fetch('/api/admin/annotations', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ann.id, is_active: !ann.is_active }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to update notice.');
      }
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                annotations: t.annotations.map((a) =>
                  a.id === ann.id ? data.annotation : a
                ),
              }
            : t
        )
      );
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to toggle notice.');
    } finally {
      setAnnotatingKey(null);
    }
  };

  const openBannerComposer = (ticket: AdminTicketRecord) => {
    const firstMeetItem = ticket.items.find((i) => i.target_snapshot?.meet_id);
    const associatedMeetId = firstMeetItem?.target_snapshot?.meet_id
      ? String(firstMeetItem.target_snapshot.meet_id)
      : '';
    const associatedMeetSource =
      firstMeetItem?.target_data_source || ticket.page_data_source;

    setBannerComposer((prev) => ({
      ...prev,
      [ticket.id]: {
        open: !prev[ticket.id]?.open,
        annotationType: 'result_omitted',
        targetPage: 'reported_page',
        associatedMeetId,
        associatedMeetSource,
        message: ANNOTATION_TYPE_META.result_omitted.defaultMessage,
      },
    }));
  };

  const handlePublishPageNotice = async (ticket: AdminTicketRecord) => {
    const cfg = bannerComposer[ticket.id];
    if (!cfg || !cfg.message.trim()) return;

    setAnnotatingKey(`banner:${ticket.id}`);
    try {
      const targets: Array<{
        data_source: string;
        entity_type: 'athlete' | 'meet';
        entity_id: string;
      }> = [];

      if (cfg.targetPage === 'reported_page' || cfg.targetPage === 'both') {
        targets.push({
          data_source: ticket.page_data_source,
          entity_type: ticket.page_entity_type,
          entity_id: ticket.page_entity_id,
        });
      }
      if (
        (cfg.targetPage === 'associated_meet' || cfg.targetPage === 'both') &&
        cfg.associatedMeetId.trim()
      ) {
        targets.push({
          data_source: cfg.associatedMeetSource,
          entity_type: 'meet',
          entity_id: cfg.associatedMeetId.trim(),
        });
      }

      const created: PublicRecordAnnotation[] = [];
      for (const target of targets) {
        const res = await fetch('/api/admin/annotations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ticket_id: ticket.id,
            data_source: target.data_source,
            entity_type: target.entity_type,
            entity_id: target.entity_id,
            parent_data_source: null,
            parent_entity_type: null,
            parent_entity_id: null,
            annotation_type: cfg.annotationType,
            display_scope: 'page_banner',
            public_message: cfg.message.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Failed to publish notice.');
        }
        created.push(data.annotation);
      }

      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? { ...t, annotations: [...created, ...t.annotations] }
            : t
        )
      );
      setBannerComposer((prev) => ({
        ...prev,
        [ticket.id]: { ...cfg, open: false },
      }));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to publish notice.');
    } finally {
      setAnnotatingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Unified Header & Filter Card */}
      <div className="card-primary p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-app-primary flex items-center gap-2">
              <Flag className="w-5 h-5 text-amber-500" />
              <span>User Issue Tickets</span>
            </h2>
            <p className="text-xs text-app-secondary mt-0.5">
              Triage reported competition discrepancies, toggle public &ldquo;Under Review&rdquo; or opt-in omission notices, and publish resolution summaries to reporters.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchTickets}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-app-tertiary hover:bg-app-hover border border-app-primary text-app-primary transition-colors cursor-pointer self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Status Tabs */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {STATUS_TABS.map((tab) => {
            const countVal =
              tab.key === 'active'
                ? counts.active_total
                : tab.key === 'all'
                  ? counts.total
                  : counts[tab.key as TicketStatus] ?? 0;
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent-primary text-white border-accent-primary'
                    : 'bg-white/[0.02] text-app-secondary hover:text-app-primary border-app-primary'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-app-tertiary text-app-secondary'
                  }`}
                >
                  {countVal}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Secondary Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-app-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ticket #, athlete, meet, or notes..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-muted"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
          >
            <option value="all">All Issue Categories</option>
            {DATA_CORRECTION_ISSUE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
          >
            <option value="all">All Data Sources</option>
            {listKnownDataSources().map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.displayName} ({s.shortBadge})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Ticket List */}
      {error && (
        <div className="p-4 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card-primary p-10 text-center text-sm text-app-muted flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading user issue tickets...</span>
        </div>
      ) : tickets.length === 0 ? (
        <div className="card-primary p-10 text-center space-y-1.5">
          <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
          <div className="text-sm font-semibold text-app-primary">
            No matching tickets in this view
          </div>
          <p className="text-xs text-app-muted">
            Switch status filters or enter Issue Reporting Mode on any athlete or meet page to file a report.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {tickets.map((ticket) => {
            const statusMeta =
              TICKET_STATUS_META[ticket.status] || TICKET_STATUS_META.open;
            const pageSrc = getDataSourceConfig(ticket.page_data_source);
            const draft = drafts[ticket.id] || {
              status: ticket.status,
              admin_internal_notes: ticket.admin_internal_notes || '',
              public_resolution_note: ticket.public_resolution_note || '',
            };
            const composer = bannerComposer[ticket.id];
            const officialMeetUrl =
              ticket.page_entity_type === 'meet' && pageSrc.buildExternalMeetUrl
                ? pageSrc.buildExternalMeetUrl(ticket.page_entity_id)
                : null;

            return (
              <div
                key={ticket.id}
                className={`card-primary p-5 space-y-4 border-l-2 ${statusMeta.accentBorder} shadow-lg dark:shadow-2xl dark:shadow-black/50`}
              >
                {/* Ticket Header & Provenance */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base font-bold font-mono text-app-primary">
                        {ticket.ticket_number}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.badgeClasses}`}
                      >
                        {statusMeta.label}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${pageSrc.badgeClasses}`}
                      >
                        {pageSrc.shortBadge}
                      </span>
                      <span className="text-[11px] text-app-muted">
                        Reporter:{' '}
                        <strong className="text-app-secondary capitalize">
                          {ticket.submitted_by_role || 'anonymous'}
                        </strong>
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-semibold text-app-primary">
                      {ticket.page_title_snapshot || ticket.page_url}
                    </h3>
                  </div>

                  <div className="text-xs text-app-muted sm:text-right shrink-0">
                    <div>Submitted {formatEasternTimestamp(ticket.created_at)}</div>
                    {ticket.resolved_at && (
                      <div className="text-emerald-500">
                        Resolved {formatEasternTimestamp(ticket.resolved_at)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Page Verification Links Bar */}
                <div className="p-3 rounded-xl bg-white/[0.02] border border-app-primary/50 dark:border-white/5 flex items-center gap-2 flex-wrap">
                  <Link
                    href={ticket.page_url}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30 transition-colors"
                  >
                    <span>
                      {ticket.page_entity_type === 'meet'
                        ? 'OWLanalytics Meet Results'
                        : 'OWLanalytics Athlete Profile'}
                    </span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>

                  {officialMeetUrl && (
                    <a
                      href={officialMeetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-300 border border-sky-500/30 transition-colors"
                    >
                      <span>Official {pageSrc.shortBadge} Meet Results</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}

                  {ticket.reference_url && (
                    <a
                      href={ticket.reference_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors"
                    >
                      <span>Reporter Reference Link</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}

                  <span className="ml-auto text-[11px] font-mono text-app-muted">
                    {ticket.page_data_source}.{ticket.page_entity_type}:#{ticket.page_entity_id}
                  </span>
                </div>

                {/* Reporter Summary Narrative */}
                {ticket.summary_notes && (
                  <div className="p-3 rounded-xl bg-white/[0.02] border border-app-primary/50 dark:border-white/5 text-xs space-y-1">
                    <div className="font-semibold text-app-secondary flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-app-muted" />
                      <span>Reporter Narrative</span>
                    </div>
                    <p className="text-app-primary whitespace-pre-wrap leading-relaxed">
                      {ticket.summary_notes}
                    </p>
                  </div>
                )}

                {/* Flagged Items Breakdown */}
                <div className="p-3.5 rounded-xl bg-white/[0.02] border border-app-primary/50 dark:border-white/5 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-app-muted">
                    Flagged Items ({ticket.items.length})
                  </div>
                  <div className="space-y-2">
                    {ticket.items.map((item, idx) => {
                      const itemSrc = getDataSourceConfig(item.target_data_source);
                      const snap = item.target_snapshot || {};
                      const activeBadge = findActiveItemAnnotation(ticket, item);
                      const itemKey = `${ticket.id}:${item.id}`;

                      return (
                        <div
                          key={item.id}
                          className="p-3 rounded-lg bg-white/[0.03] border border-app-primary/60 dark:border-white/5 space-y-2 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-app-muted">
                                #{idx + 1}
                              </span>
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${itemSrc.badgeClasses}`}
                              >
                                {itemSrc.shortBadge}
                              </span>
                              <span className="font-semibold text-app-primary">
                                {ISSUE_CATEGORY_LABELS[item.issue_category] ||
                                  item.issue_category}
                              </span>
                              {item.target_entity_id && (
                                <code className="px-1.5 py-0.2 rounded bg-app-primary/70 text-[10px] text-app-muted">
                                  {item.target_entity_type}:#{item.target_entity_id}
                                </code>
                              )}
                            </div>

                            {item.target_entity_id && (
                              <button
                                type="button"
                                disabled={annotatingKey === itemKey}
                                onClick={() =>
                                  handleToggleItemUnderReview(ticket, item)
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                  activeBadge
                                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
                                    : 'bg-app-tertiary hover:bg-app-hover text-app-secondary border-app-primary'
                                }`}
                              >
                                {annotatingKey === itemKey ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : activeBadge ? (
                                  <EyeOff className="w-3 h-3" />
                                ) : (
                                  <Eye className="w-3 h-3" />
                                )}
                                <span>
                                  {activeBadge
                                    ? 'Hide "Under Review" Badge'
                                    : 'Show "Under Review" Badge'}
                                </span>
                              </button>
                            )}
                          </div>

                          {/* Captured Snapshot Context */}
                          {Object.keys(snap).length > 0 && (
                            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-app-secondary">
                              {snap.meet_name ? (
                                <span>
                                  Meet: <strong className="text-app-primary">{String(snap.meet_name)}</strong>
                                  {snap.meet_id ? ` (#${String(snap.meet_id)})` : ''}
                                </span>
                              ) : null}
                              {snap.date ? <span>Date: {String(snap.date)}</span> : null}
                              {snap.lifter_name || snap.athlete_name ? (
                                <span>
                                  Athlete:{' '}
                                  <strong className="text-app-primary">
                                    {String(snap.lifter_name || snap.athlete_name)}
                                  </strong>
                                </span>
                              ) : null}
                              {snap.weight_class ? (
                                <span>Weight Class: {String(snap.weight_class)}</span>
                              ) : null}
                              {snap.body_weight_kg ? (
                                <span>BW: {String(snap.body_weight_kg)}kg</span>
                              ) : null}
                              {snap.best_snatch ? (
                                <span>Snatch: {String(snap.best_snatch)}kg</span>
                              ) : null}
                              {snap.best_cj ? (
                                <span>C&amp;J: {String(snap.best_cj)}kg</span>
                              ) : null}
                              {snap.total ? (
                                <span>Total: {String(snap.total)}kg</span>
                              ) : null}
                            </div>
                          )}

                          {item.item_notes && (
                            <p className="text-app-primary">
                              Note: {item.item_notes}
                            </p>
                          )}

                          {/* Omnisearch-Attached Related Entities */}
                          {Array.isArray(item.related_entities) &&
                            item.related_entities.length > 0 && (
                              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                <span className="text-[11px] text-app-muted">
                                  Linked via Omnisearch:
                                </span>
                                {item.related_entities.map((ref, rIdx) => {
                                  const rSrc = getDataSourceConfig(ref.data_source);
                                  return (
                                    <Link
                                      key={`${ref.entity_id}-${rIdx}`}
                                      href={ref.url}
                                      target="_blank"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 border border-indigo-500/25"
                                    >
                                      <span>[{rSrc.shortBadge}]</span>
                                      <span>{ref.label}</span>
                                      <ExternalLink className="w-2.5 h-2.5" />
                                    </Link>
                                  );
                                })}
                              </div>
                            )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Opt-In Public Disclosure Notices */}
                <div className="p-3.5 rounded-xl bg-white/[0.02] border border-app-primary/50 dark:border-white/5 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-bold uppercase tracking-wider text-app-muted flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                      <span>
                        Public Record Notices ({ticket.annotations.filter((a) => a.is_active).length} active)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openBannerComposer(ticket)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-app-tertiary hover:bg-app-hover border border-app-primary text-app-primary transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Publish Page Disclosure Notice</span>
                    </button>
                  </div>

                  {composer?.open && (
                    <div className="p-3 rounded-lg bg-white/[0.03] border border-amber-500/30 space-y-2.5 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-app-secondary">
                            Notice Type
                          </label>
                          <select
                            value={composer.annotationType}
                            onChange={(e) => {
                              const nextType = e.target.value as AnnotationType;
                              setBannerComposer((prev) => ({
                                ...prev,
                                [ticket.id]: {
                                  ...composer,
                                  annotationType: nextType,
                                  message:
                                    ANNOTATION_TYPE_META[nextType].defaultMessage,
                                },
                              }));
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
                          >
                            <option value="result_omitted">
                              Result Omitted (Page Disclosure)
                            </option>
                            <option value="result_corrected">
                              Result Corrected (Page Disclosure)
                            </option>
                            <option value="under_review">
                              Under Review (Page Banner)
                            </option>
                            <option value="notice">General Data Notice</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-app-secondary">
                            Display Target
                          </label>
                          <select
                            value={composer.targetPage}
                            onChange={(e) =>
                              setBannerComposer((prev) => ({
                                ...prev,
                                [ticket.id]: {
                                  ...composer,
                                  targetPage: e.target.value as any,
                                },
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
                          >
                            <option value="reported_page">
                              Reported {ticket.page_entity_type === 'meet' ? 'Meet' : 'Athlete'} Page Only
                            </option>
                            {composer.associatedMeetId &&
                              ticket.page_entity_type === 'athlete' && (
                                <>
                                  <option value="associated_meet">
                                    Associated Meet Page (#{composer.associatedMeetId}) Only
                                  </option>
                                  <option value="both">
                                    Both Athlete Page &amp; Meet Page (#{composer.associatedMeetId})
                                  </option>
                                </>
                              )}
                          </select>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-app-secondary">
                          Public Message (Shown on page)
                        </label>
                        <textarea
                          rows={2}
                          value={composer.message}
                          onChange={(e) =>
                            setBannerComposer((prev) => ({
                              ...prev,
                              [ticket.id]: {
                                ...composer,
                                message: e.target.value,
                              },
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
                        />
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setBannerComposer((prev) => ({
                              ...prev,
                              [ticket.id]: { ...composer, open: false },
                            }))
                          }
                          className="px-3 py-1 rounded-lg text-xs text-app-secondary hover:text-app-primary cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={annotatingKey === `banner:${ticket.id}`}
                          onClick={() => handlePublishPageNotice(ticket)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors cursor-pointer"
                        >
                          {annotatingKey === `banner:${ticket.id}` && (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          )}
                          <span>Publish Notice</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {ticket.annotations.length > 0 && (
                    <div className="space-y-1.5">
                      {ticket.annotations.map((ann) => (
                        <div
                          key={ann.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white/[0.03] border border-app-primary/50 dark:border-white/5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${
                                  ann.is_active
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                                    : 'bg-slate-500/15 text-slate-500 border-slate-500/30'
                                }`}
                              >
                                {ann.is_active ? 'LIVE' : 'HIDDEN'}
                              </span>
                              <span className="font-semibold text-app-primary">
                                {ANNOTATION_TYPE_META[ann.annotation_type]?.label ||
                                  ann.annotation_type}
                              </span>
                              <code className="text-[10px] text-app-muted">
                                {ann.data_source}.{ann.entity_type}:#{ann.entity_id}
                              </code>
                            </div>
                            <p className="text-[11px] text-app-secondary truncate mt-0.5">
                              {ann.public_message}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={annotatingKey === `ann:${ann.id}`}
                            onClick={() =>
                              handleToggleAnnotationActive(ticket.id, ann)
                            }
                            className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-app-tertiary hover:bg-app-hover border border-app-primary text-app-primary shrink-0 cursor-pointer"
                          >
                            {ann.is_active ? 'Deactivate' : 'Reactivate'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Admin Triage & Reporter Feedback Bar */}
                <div className="p-4 rounded-xl bg-white/[0.02] border border-app-primary/50 dark:border-white/5 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-app-secondary">
                        Internal Admin Notes (Private — never visible to reporter)
                      </label>
                      <textarea
                        rows={2}
                        value={draft.admin_internal_notes}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [ticket.id]: {
                              ...draft,
                              admin_internal_notes: e.target.value,
                            },
                          }))
                        }
                        placeholder="Private verification notes or follow-up steps..."
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-muted"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                        Public Resolution Summary (Visible to reporter via ticket lookup)
                      </label>
                      <textarea
                        rows={2}
                        value={draft.public_resolution_note}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [ticket.id]: {
                              ...draft,
                              public_resolution_note: e.target.value,
                            },
                          }))
                        }
                        placeholder="Explain what was updated or verified for the submitting user..."
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-emerald-500/35 text-app-primary placeholder:text-app-muted"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-app-secondary">
                        Ticket Status:
                      </label>
                      <select
                        value={draft.status}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [ticket.id]: {
                              ...draft,
                              status: e.target.value as TicketStatus,
                            },
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-app-primary border border-app-secondary text-app-primary"
                      >
                        {TICKET_STATUS_VALUES.map((st) => (
                          <option key={st} value={st}>
                            {TICKET_STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      {savedToastId === ticket.id && (
                        <span className="text-xs font-medium text-emerald-500">
                          Saved
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={savingTicketId === ticket.id}
                        onClick={() => handleSaveTicket(ticket.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-accent-primary hover:bg-accent-primary-hover text-white disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        {savingTicketId === ticket.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        <span>Save Triage &amp; Feedback</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Reserved Quick Actions Slot for Future Direct Mutations */}
                <div className="flex items-center justify-between text-[11px] text-app-muted pt-1 border-t border-app-primary/40 dark:border-white/5">
                  <span className="inline-flex items-center gap-1.5">
                    <Wrench className="w-3 h-3" />
                    <span>
                      Quick Actions: Direct database mutation shortcuts will plug in here in a future phase.
                    </span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
