'use client';

import React, { useState } from 'react';
import {
  Check,
  Flag,
  Plus,
  Send,
  Trash2,
  Users,
  X,
  FileWarning,
} from 'lucide-react';
import type { RelatedEntityRef } from '@/lib/reporting/types';
import { useReportingMode } from './ReportingModeProvider';
import { OmnisearchEntityPicker } from './OmnisearchEntityPicker';

export function ReportingStagingBar() {
  const {
    isReportingMode,
    pageContext,
    stagedItems,
    isTargetStaged,
    addStagedItem,
    toggleStagedItem,
    clearStagedItems,
    exitReportingMode,
    setDrawerOpen,
  } = useReportingMode();

  const [showMissingModal, setShowMissingModal] = useState(false);
  const [missingNotes, setMissingNotes] = useState('');
  const [missingRelated, setMissingRelated] = useState<RelatedEntityRef[]>([]);

  if (!isReportingMode || !pageContext) return null;

  const isAthletePage = pageContext.page_entity_type === 'athlete';
  const splitKey = `split:${pageContext.page_data_source}:${pageContext.page_entity_id}`;
  const meetDetailsKey = `meet_metadata:${pageContext.page_data_source}:${pageContext.page_entity_id}`;
  const isSplitStaged = isTargetStaged(splitKey);
  const isMeetDetailsStaged = isTargetStaged(meetDetailsKey);

  const handleConfirmMissingResult = (e: React.FormEvent) => {
    e.preventDefault();
    const key = `missing:${pageContext.page_data_source}:${pageContext.page_entity_id}:${Date.now()}`;
    const linkedSummary =
      missingRelated.length > 0
        ? missingRelated.map((r) => r.label).join(', ')
        : null;

    addStagedItem({
      key,
      target_data_source: pageContext.page_data_source,
      target_entity_type: 'missing_result',
      target_entity_id: null,
      label: isAthletePage
        ? linkedSummary
          ? `Missing result: ${linkedSummary}`
          : `Missing competition result(s) for ${pageContext.page_title}`
        : linkedSummary
          ? `Missing athlete: ${linkedSummary}`
          : `Missing athlete or division result(s) in ${pageContext.page_title}`,
      sub_label: missingNotes.trim()
        ? missingNotes.trim().slice(0, 120)
        : 'Missing record report',
      target_snapshot: {
        page_title: pageContext.page_title,
        page_entity_type: pageContext.page_entity_type,
        page_entity_id: pageContext.page_entity_id,
        ...(isAthletePage
          ? {
              lifter_id: pageContext.primary_lifter_id ?? null,
              membership_number:
                pageContext.primary_membership_number ?? null,
            }
          : {}),
      },
      issue_category: 'missing_results',
      item_notes: missingNotes.trim() || undefined,
      related_entities: missingRelated,
    });

    setMissingNotes('');
    setMissingRelated([]);
    setShowMissingModal(false);
  };

  const handleToggleSplitProfiles = () => {
    toggleStagedItem({
      key: splitKey,
      target_data_source: pageContext.page_data_source,
      target_entity_type: 'athlete_profile',
      target_entity_id: pageContext.page_entity_id,
      label: `Split profiles for ${pageContext.page_title}`,
      sub_label: 'Results split across multiple athlete profiles',
      target_snapshot: {
        athlete_name: pageContext.page_title,
        page_entity_id: pageContext.page_entity_id,
        lifter_id: pageContext.primary_lifter_id ?? null,
        membership_number: pageContext.primary_membership_number ?? null,
      },
      issue_category: 'split_athlete_profiles',
      related_entities: [],
    });
  };

  const handleToggleMeetDetails = () => {
    toggleStagedItem({
      key: meetDetailsKey,
      target_data_source: pageContext.page_data_source,
      target_entity_type: 'meet_metadata',
      target_entity_id: pageContext.page_entity_id,
      label: `Meet Details: ${pageContext.page_title}`,
      sub_label: 'Name, date, location, level, or official link',
      target_snapshot: {
        meet_id: pageContext.page_entity_id,
        meet_name: pageContext.page_title,
      },
      issue_category: 'incorrect_result_data',
      related_entities: [],
    });
  };

  return (
    <>
      {/* Dedicated Lightweight "Add Missing Result" Modal */}
      {showMissingModal && (
        <div
          className="fixed inset-0 z-[1150] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
          onClick={() => setShowMissingModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Add missing result to report"
        >
          <form
            onSubmit={handleConfirmMissingResult}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-app-primary bg-app-secondary shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-app-primary flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-app-primary">
                  {isAthletePage
                    ? 'Add Missing Competition Result'
                    : 'Add Missing Athlete or Division Result'}
                </h3>
                <p className="text-xs text-app-muted mt-0.5">
                  {isAthletePage
                    ? `Report a competition that is not listed on ${pageContext.page_title}'s profile.`
                    : `Report an athlete or division missing from ${pageContext.page_title}.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMissingModal(false)}
                className="p-1.5 rounded-lg text-app-muted hover:text-app-primary hover:bg-app-tertiary transition-colors cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-app-secondary">
                  {isAthletePage
                    ? 'Search and attach the missing meet (optional)'
                    : 'Search and attach the missing athlete (optional)'}
                </label>
                <OmnisearchEntityPicker
                  allowedTypes={isAthletePage ? ['meet'] : ['athlete']}
                  selected={missingRelated}
                  onChange={setMissingRelated}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-app-secondary">
                  Details (meet name, date, weight class, lifts, or division)
                </label>
                <textarea
                  rows={3}
                  value={missingNotes}
                  onChange={(e) => setMissingNotes(e.target.value)}
                  placeholder={
                    isAthletePage
                      ? 'E.g. Competed at 2025 American Open Series 1 in the 81 kg class (110/140/250)...'
                      : 'E.g. Missing Women’s 64 kg Open division or athlete Jane Doe (85/105/190)...'
                  }
                  className="w-full px-3 py-2 rounded-lg text-xs bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-muted focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-app-primary flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowMissingModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-app-secondary hover:text-app-primary hover:bg-app-tertiary transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={missingRelated.length === 0 && !missingNotes.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add to Report</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Sticky Bottom Staging Bar */}
      <div
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[1100] w-[calc(100%-1.5rem)] max-w-5xl"
        role="region"
        aria-label="Issue Reporting Mode controls"
      >
        <div className="rounded-2xl border border-amber-500/50 bg-app-secondary/95 backdrop-blur-md shadow-2xl px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-300 shrink-0">
              <Flag className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-app-primary flex items-center gap-2 flex-wrap">
                <span>Issue Reporting Mode</span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500 text-slate-950">
                  {stagedItems.length} flagged
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-app-secondary truncate">
                Click any highlighted name, metadata block, or competition row on{' '}
                <span className="font-medium text-app-primary">
                  {pageContext.page_title}
                </span>{' '}
                to flag it.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setShowMissingModal(true)}
              title={
                isAthletePage
                  ? 'Add a competition result that is missing from this profile'
                  : 'Add an athlete or division missing from this meet'
              }
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-app-tertiary hover:bg-app-hover text-app-primary border border-app-primary transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Missing Result</span>
            </button>

            {isAthletePage ? (
              <button
                type="button"
                onClick={handleToggleSplitProfiles}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isSplitStaged
                    ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/50'
                    : 'bg-app-tertiary hover:bg-app-hover text-app-primary border-app-primary'
                }`}
              >
                {isSplitStaged ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Users className="w-3.5 h-3.5" />
                )}
                <span>Split Profiles</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleMeetDetails}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isMeetDetailsStaged
                    ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/50'
                    : 'bg-app-tertiary hover:bg-app-hover text-app-primary border-app-primary'
                }`}
              >
                {isMeetDetailsStaged ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <FileWarning className="w-3.5 h-3.5" />
                )}
                <span>Meet Details</span>
              </button>
            )}

            {stagedItems.length > 0 && (
              <button
                type="button"
                onClick={clearStagedItems}
                title="Clear all staged flags"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs text-app-muted hover:text-rose-500 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              disabled={stagedItems.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Review &amp; Submit ({stagedItems.length})</span>
            </button>

            <button
              type="button"
              onClick={exitReportingMode}
              title="Exit Issue Reporting Mode"
              className="p-1.5 rounded-lg text-app-muted hover:text-app-primary hover:bg-app-tertiary transition-colors cursor-pointer"
              aria-label="Exit Issue Reporting Mode"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
