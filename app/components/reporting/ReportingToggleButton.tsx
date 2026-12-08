'use client';

import React from 'react';
import { Flag, X } from 'lucide-react';
import { useAuth } from '@/app/components/AuthProvider';
import { canUseIssueReporting } from '@/lib/reporting/access';
import { useReportingMode } from './ReportingModeProvider';

interface ReportingToggleButtonProps {
  className?: string;
}

export function ReportingToggleButton({
  className = '',
}: ReportingToggleButtonProps) {
  const { user } = useAuth();
  const { isReportingMode, toggleReportingMode, pageContext, stagedItems } =
    useReportingMode();

  if (!pageContext || !canUseIssueReporting(user)) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={toggleReportingMode}
      title={
        isReportingMode
          ? 'Exit Issue Reporting Mode and return to normal browsing'
          : 'Enter Issue Reporting Mode to flag incorrect results, names, or missing data on this page'
      }
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
        isReportingMode
          ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/50 hover:bg-amber-500/30'
          : 'bg-transparent hover:bg-app-tertiary text-app-secondary hover:text-app-primary border-app-secondary'
      } ${className}`}
    >
      {isReportingMode ? (
        <>
          <X className="w-3.5 h-3.5" />
          <span>
            Exit Reporting Mode
            {stagedItems.length > 0 ? ` (${stagedItems.length})` : ''}
          </span>
        </>
      ) : (
        <>
          <Flag className="w-3.5 h-3.5" />
          <span>Report Data Issue</span>
        </>
      )}
    </button>
  );
}
