'use client';

import React, { useState, useRef, useEffect } from 'react';
import { AlertCircle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import {
  ANNOTATION_TYPE_META,
  formatEasternTimestamp,
  type PublicRecordAnnotation,
} from '@/lib/reporting/types';

interface PublicAnnotationBadgeProps {
  annotations?: PublicRecordAnnotation[];
}

export function PublicAnnotationBadge({
  annotations,
}: PublicAnnotationBadgeProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  if (!annotations || annotations.length === 0) return null;

  const primary = annotations[0];
  const meta =
    ANNOTATION_TYPE_META[primary.annotation_type] || ANNOTATION_TYPE_META.notice;
  const isReview = primary.annotation_type === 'under_review';
  const isCorrected = primary.annotation_type === 'result_corrected';
  const isOmitted = primary.annotation_type === 'result_omitted';

  const pillClasses = isReview
    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/25'
    : isCorrected
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/25'
      : isOmitted
        ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35 hover:bg-indigo-500/25'
        : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35 hover:bg-sky-500/25';

  const Icon = isReview
    ? ShieldAlert
    : isCorrected
      ? CheckCircle2
      : isOmitted
        ? AlertCircle
        : Info;

  return (
    <span ref={containerRef} className="relative inline-flex items-center shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        title={primary.public_message}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border transition-colors cursor-pointer ${pillClasses}`}
      >
        <Icon className="w-3 h-3 shrink-0" />
        <span>{meta.shortBadge}</span>
        {annotations.length > 1 && <span>+{annotations.length - 1}</span>}
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-1.5 z-50 w-72 p-3 rounded-xl border border-app-primary bg-app-secondary text-app-primary shadow-xl text-left whitespace-normal"
        >
          <div className="space-y-2.5">
            {annotations.map((ann) => {
              const annMeta =
                ANNOTATION_TYPE_META[ann.annotation_type] ||
                ANNOTATION_TYPE_META.notice;
              return (
                <div key={ann.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-app-primary">
                      {annMeta.label}
                    </span>
                    <span className="text-[10px] text-app-muted">
                      {formatEasternTimestamp(ann.updated_at || ann.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-app-secondary leading-relaxed">
                    {ann.public_message}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </span>
  );
}
