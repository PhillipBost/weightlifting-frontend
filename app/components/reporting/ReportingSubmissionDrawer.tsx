'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flag,
  Layers,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  getIssueOptionsForTarget,
  getSharedBatchOptions,
  type DataCorrectionIssueCategory,
} from '@/lib/reporting/types';
import { getDataSourceConfig } from '@/lib/reporting/sources';
import { useReportingMode } from './ReportingModeProvider';
import { OmnisearchEntityPicker } from './OmnisearchEntityPicker';

export function ReportingSubmissionDrawer() {
  const {
    isDrawerOpen,
    setDrawerOpen,
    pageContext,
    stagedItems,
    updateStagedItem,
    applyCategoryToAll,
    removeStagedItem,
    clearStagedItems,
    exitReportingMode,
    lastSubmittedTicket,
    setLastSubmittedTicket,
  } = useReportingMode();

  const sharedBatchOptions = useMemo(
    () => getSharedBatchOptions(stagedItems, pageContext?.page_entity_type),
    [stagedItems, pageContext?.page_entity_type]
  );

  const [batchCategory, setBatchCategory] =
    useState<DataCorrectionIssueCategory>('incorrect_result_data');

  useEffect(() => {
    if (
      sharedBatchOptions.length > 0 &&
      !sharedBatchOptions.some((o) => o.value === batchCategory)
    ) {
      setBatchCategory(sharedBatchOptions[0].value);
    }
  }, [sharedBatchOptions, batchCategory]);
  const [summaryNotes, setSummaryNotes] = useState('');
  const [referenceUrl, setReferenceUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);

  if (!isDrawerOpen) return null;

  const handleCopy = async (text: string, field: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pageContext || stagedItems.length === 0) return;

    setError(null);

    const missingCategory = stagedItems.some((item) => !item.issue_category);
    if (missingCategory) {
      setError('Please select an issue type for every flagged item.');
      return;
    }

    const needsExplanation = stagedItems.some(
      (item) => item.issue_category === 'other'
    );
    if (
      needsExplanation &&
      !summaryNotes.trim() &&
      !stagedItems.some(
        (item) => item.issue_category === 'other' && item.item_notes?.trim()
      )
    ) {
      setError(
        'Please provide a brief explanation when selecting "Other data issue".'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          page_data_source: pageContext.page_data_source,
          page_entity_type: pageContext.page_entity_type,
          page_entity_id: pageContext.page_entity_id,
          page_url: pageContext.page_url,
          page_title_snapshot: pageContext.page_title,
          summary_notes: summaryNotes.trim() || null,
          reference_url: referenceUrl.trim() || null,
          items: stagedItems.map((item) => ({
            target_data_source: item.target_data_source,
            target_entity_type: item.target_entity_type,
            target_entity_id: item.target_entity_id,
            issue_category: item.issue_category,
            item_notes: item.item_notes?.trim() || null,
            target_snapshot: item.target_snapshot,
            related_entities: item.related_entities || [],
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Failed to submit issue report.');
      }

      setLastSubmittedTicket({
        ticket_id: data.ticket_id,
        ticket_number: data.ticket_number,
        tracking_code: data.tracking_code,
        status: data.status,
        created_at: data.created_at,
      });
      clearStagedItems();
      setSummaryNotes('');
      setReferenceUrl('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to submit issue report.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const statusUrl =
    lastSubmittedTicket && typeof window !== 'undefined'
      ? `${window.location.origin}/tickets?code=${encodeURIComponent(
          lastSubmittedTicket.tracking_code
        )}`
      : lastSubmittedTicket
        ? `/tickets?code=${encodeURIComponent(lastSubmittedTicket.tracking_code)}`
        : '';

  return (
    <div
      className="fixed inset-0 z-[1200] flex justify-end bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Review and submit data issue report"
    >
      <div
        className="w-full max-w-2xl h-full bg-app-secondary border-l border-app-primary shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div className="px-5 py-4 border-b border-app-primary flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-app-primary truncate">
                {lastSubmittedTicket
                  ? 'Issue Report Submitted'
                  : 'Review & Submit Data Issue'}
              </h2>
              {pageContext && !lastSubmittedTicket && (
                <p className="text-xs text-app-muted truncate">
                  {pageContext.page_title} ({pageContext.page_url})
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (lastSubmittedTicket) {
                exitReportingMode();
              } else {
                setDrawerOpen(false);
              }
            }}
            className="p-1.5 rounded-lg text-app-muted hover:text-app-primary hover:bg-app-tertiary transition-colors cursor-pointer"
            aria-label="Close drawer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        {lastSubmittedTicket ? (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-5 space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span className="font-bold text-base">
                  Ticket {lastSubmittedTicket.ticket_number} Created
                </span>
              </div>
              <p className="text-xs sm:text-sm text-app-secondary leading-relaxed">
                Your report has been queued for administrative review. Save the
                tracking code below to check status updates and read the
                resolution summary at any time.
              </p>
            </div>

            <div className="rounded-xl border border-app-primary bg-app-primary/50 p-5 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-app-muted">
                Reusable Tracking Code (Shown Once)
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <code className="text-xl sm:text-2xl font-mono font-bold tracking-widest text-amber-600 dark:text-amber-300 select-all">
                  {lastSubmittedTicket.tracking_code}
                </code>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(lastSubmittedTicket.tracking_code, 'code')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-app-tertiary hover:bg-app-hover border border-app-primary text-app-primary transition-colors cursor-pointer"
                  >
                    {copiedField === 'code' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Copied Code</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopy(statusUrl, 'link')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-app-tertiary hover:bg-app-hover border border-app-primary text-app-primary transition-colors cursor-pointer"
                  >
                    {copiedField === 'link' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Copied Link</span>
                      </>
                    ) : (
                      <>
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Copy Status Link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              <p className="text-xs text-app-muted">
                For privacy, this code is stored as a one-way hash and cannot be
                retrieved later if you are not signed in. You can reuse it as
                often as you like on the Ticket Status page.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <Link
                href={`/tickets?code=${encodeURIComponent(
                  lastSubmittedTicket.tracking_code
                )}`}
                onClick={() => exitReportingMode()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-accent-primary hover:bg-accent-primary-hover text-white transition-colors"
              >
                <span>Open Ticket Status</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => exitReportingMode()}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-app-tertiary hover:bg-app-hover border border-app-primary text-app-primary transition-colors cursor-pointer"
              >
                Return to Browsing
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex-1 flex flex-col overflow-hidden"
          >
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {error && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/35 text-xs text-rose-700 dark:text-rose-300">
                  {error}
                </div>
              )}

              {/* Batch Categorization Bar (only when 2+ staged items share valid categories) */}
              {stagedItems.length >= 2 && sharedBatchOptions.length > 0 && (
                <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-app-primary">
                    <Layers className="w-3.5 h-3.5 text-amber-500" />
                    <span>
                      Batch Categorize All {stagedItems.length} Flagged Items
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={batchCategory}
                      onChange={(e) =>
                        setBatchCategory(
                          e.target.value as DataCorrectionIssueCategory
                        )
                      }
                      className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary"
                    >
                      {sharedBatchOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => applyCategoryToAll(batchCategory)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 border border-amber-500/40 transition-colors cursor-pointer shrink-0"
                    >
                      Apply to All
                    </button>
                  </div>
                </div>
              )}

              {/* Staged Items List */}
              {stagedItems.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-dashed border-app-secondary text-xs text-app-muted">
                  No items are currently flagged. Close this drawer and click
                  any highlighted item on the page to flag it.
                </div>
              ) : (
                <div className="space-y-3">
                  {stagedItems.map((item, idx) => {
                    const src = getDataSourceConfig(item.target_data_source);
                    const itemOptions = getIssueOptionsForTarget(
                      item.target_entity_type,
                      pageContext?.page_entity_type
                    );
                    const effectiveCategory =
                      item.issue_category &&
                      itemOptions.some((o) => o.value === item.issue_category)
                        ? item.issue_category
                        : itemOptions[0]?.value || '';
                    const selectedOption = itemOptions.find(
                      (o) => o.value === effectiveCategory
                    );

                    return (
                      <div
                        key={item.key}
                        className="p-4 rounded-xl border border-app-primary bg-app-primary/40 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[11px] font-bold text-app-muted">
                                #{idx + 1}
                              </span>
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${src.badgeClasses}`}
                              >
                                {src.shortBadge}
                              </span>
                              <span className="text-xs sm:text-sm font-semibold text-app-primary">
                                {item.label}
                              </span>
                            </div>
                            {item.sub_label && (
                              <p className="text-[11px] text-app-muted mt-0.5">
                                {item.sub_label}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeStagedItem(item.key)}
                            className="p-1 text-app-muted hover:text-rose-500 transition-colors cursor-pointer shrink-0"
                            aria-label={`Remove ${item.label}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-app-secondary">
                            What is the issue?
                          </label>
                          {itemOptions.length === 1 ? (
                            <div className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200">
                              {itemOptions[0].label}
                            </div>
                          ) : (
                            <select
                              value={effectiveCategory}
                              onChange={(e) =>
                                updateStagedItem(item.key, {
                                  issue_category: e.target
                                    .value as DataCorrectionIssueCategory,
                                })
                              }
                              required
                              className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                            >
                              <option value="" disabled>
                                Select an issue type...
                              </option>
                              {itemOptions.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          )}
                          {selectedOption && (
                            <p className="text-[11px] text-app-muted">
                              {selectedOption.description}
                            </p>
                          )}
                        </div>

                        {/* Contextual Omnisearch Entity Picker */}
                        {selectedOption?.pickerTypes && (
                          <div className="space-y-1">
                            <label className="block text-[11px] font-semibold text-app-secondary">
                              {selectedOption.pickerPrompt ||
                                'Link related record (optional)'}
                            </label>
                            <OmnisearchEntityPicker
                              allowedTypes={selectedOption.pickerTypes}
                              selected={item.related_entities || []}
                              onChange={(next) =>
                                updateStagedItem(item.key, {
                                  related_entities: next,
                                })
                              }
                            />
                          </div>
                        )}

                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-app-secondary">
                            Item-specific details (optional)
                          </label>
                          <input
                            type="text"
                            value={item.item_notes || ''}
                            onChange={(e) =>
                              updateStagedItem(item.key, {
                                item_notes: e.target.value,
                              })
                            }
                            placeholder={
                              item.issue_category === 'name_spelling'
                                ? 'Suggested spelling or name correction...'
                                : item.issue_category === 'missing_results'
                                  ? 'Meet name, approximate date, weight class, or lifts...'
                                  : 'E.g. Snatch should be 105 kg instead of 150 kg...'
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-muted focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Overall Narrative & Reference Link */}
              <div className="space-y-3 pt-2 border-t border-app-primary">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-app-primary">
                    Additional Context / Narrative
                  </label>
                  <textarea
                    rows={3}
                    value={summaryNotes}
                    onChange={(e) => setSummaryNotes(e.target.value)}
                    placeholder="Provide any extra background that will help verify and resolve this report..."
                    className="w-full px-3 py-2 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-muted focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-app-primary">
                    Official Federation / Results Reference URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={referenceUrl}
                    onChange={(e) => setReferenceUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3 py-1.5 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-muted focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                  />
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="px-5 py-3.5 border-t border-app-primary bg-app-secondary flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-app-secondary hover:text-app-primary hover:bg-app-tertiary transition-colors cursor-pointer"
              >
                Keep Flagging on Page
              </button>
              <button
                type="submit"
                disabled={submitting || stagedItems.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {submitting
                    ? 'Submitting...'
                    : `Submit Ticket (${stagedItems.length} ${
                        stagedItems.length === 1 ? 'item' : 'items'
                      })`}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
