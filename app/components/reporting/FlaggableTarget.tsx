'use client';

import React, { type ReactNode } from 'react';
import { Check, Flag } from 'lucide-react';
import type { StagedFlagTarget } from '@/lib/reporting/types';
import { useReportingMode } from './ReportingModeProvider';

interface FlaggableTargetProps {
  target: StagedFlagTarget;
  children: ReactNode;
  className?: string;
  inline?: boolean;
}

/**
 * Declarative wrapper for non-table page regions (athlete name, biographical
 * metadata, meet header details). Renders completely invisibly in View Mode.
 */
export function FlaggableTarget({
  target,
  children,
  className = '',
  inline = false,
}: FlaggableTargetProps) {
  const { isReportingMode, isTargetStaged, toggleStagedItem } =
    useReportingMode();

  if (!isReportingMode) {
    return <>{children}</>;
  }

  const selected = isTargetStaged(target.key);
  const Tag = inline ? 'span' : 'div';

  const handleCaptureClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleStagedItem(target);
  };

  return (
    <Tag
      onClickCapture={handleCaptureClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleStagedItem(target);
        }
      }}
      title={`Click to ${selected ? 'unflag' : 'flag'}: ${target.label}`}
      className={`relative rounded-lg transition-all cursor-pointer select-none ${
        selected
          ? 'ring-2 ring-amber-500 bg-amber-500/10 p-1.5 -m-1.5'
          : 'outline outline-1 outline-dashed outline-amber-500/50 hover:outline-amber-500 hover:bg-amber-500/5 p-1.5 -m-1.5'
      } ${className}`}
    >
      {children}
      <span
        className={`inline-flex items-center gap-1 ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-semibold align-middle border ${
          selected
            ? 'bg-amber-500 text-slate-950 border-amber-400'
            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
        }`}
      >
        {selected ? (
          <>
            <Check className="w-2.5 h-2.5" />
            <span>Flagged</span>
          </>
        ) : (
          <>
            <Flag className="w-2.5 h-2.5" />
            <span>Flag</span>
          </>
        )}
      </span>
    </Tag>
  );
}

/**
 * Table-safe row helper for <tr> elements inside <tbody> so we never inject
 * invalid <div> wrappers inside tables. Returns zero-overhead empty props in View Mode.
 */
export function useFlaggableRowProps() {
  const { isReportingMode, isTargetStaged, toggleStagedItem } =
    useReportingMode();

  const getRowProps = (target: StagedFlagTarget) => {
    if (!isReportingMode) {
      return {
        isReportingMode: false,
        isSelected: false,
        rowClassName: '',
        onClickCapture: undefined as ((e: React.MouseEvent) => void) | undefined,
      };
    }

    const isSelected = isTargetStaged(target.key);
    return {
      isReportingMode: true,
      isSelected,
      rowClassName: isSelected
        ? 'bg-amber-500/15 dark:bg-amber-500/20 ring-1 ring-inset ring-amber-500/70 cursor-pointer'
        : 'hover:bg-amber-500/10 cursor-pointer outline-1 outline-dashed outline-amber-500/25',
      onClickCapture: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        toggleStagedItem(target);
      },
    };
  };

  return { isReportingMode, getRowProps };
}

/**
 * Compact inline indicator rendered inside the first/primary cell of a <tr>
 * only when Reporting Mode is active.
 */
export function FlaggableRowPill({ selected }: { selected: boolean }) {
  return (
    <span
      className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${
        selected
          ? 'bg-amber-500 text-slate-950 border-amber-400'
          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
      }`}
    >
      {selected ? (
        <>
          <Check className="w-2.5 h-2.5" />
          <span>Flagged</span>
        </>
      ) : (
        <>
          <Flag className="w-2.5 h-2.5" />
          <span>Flag</span>
        </>
      )}
    </span>
  );
}
