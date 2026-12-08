'use client';

import React from 'react';
import { AlertCircle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import {
  ANNOTATION_TYPE_META,
  formatEasternTimestamp,
  type PublicRecordAnnotation,
} from '@/lib/reporting/types';

interface PublicAnnotationBannerProps {
  banners: PublicRecordAnnotation[];
  className?: string;
}

export function PublicAnnotationBanner({
  banners,
  className = '',
}: PublicAnnotationBannerProps) {
  if (!banners || banners.length === 0) return null;

  return (
    <div className={`space-y-2.5 ${className}`} role="region" aria-label="Data notices">
      {banners.map((banner) => {
        const meta = ANNOTATION_TYPE_META[banner.annotation_type] || ANNOTATION_TYPE_META.notice;
        const isReview = banner.annotation_type === 'under_review';
        const isOmitted = banner.annotation_type === 'result_omitted';
        const isCorrected = banner.annotation_type === 'result_corrected';

        const toneClasses = isReview
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
          : isOmitted
            ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-900 dark:text-indigo-200'
            : isCorrected
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
              : 'bg-sky-500/10 border-sky-500/30 text-sky-900 dark:text-sky-200';

        const Icon = isReview
          ? ShieldAlert
          : isOmitted
            ? AlertCircle
            : isCorrected
              ? CheckCircle2
              : Info;

        return (
          <div
            key={banner.id}
            className={`flex items-start gap-3 px-4 py-3 rounded-xl border text-sm ${toneClasses}`}
          >
            <Icon className="w-4 h-4 mt-0.5 shrink-0 opacity-90" />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{meta.label}</span>
                <span className="text-[11px] opacity-75">
                  Updated {formatEasternTimestamp(banner.updated_at || banner.created_at)}
                </span>
              </div>
              <p className="mt-0.5 text-xs sm:text-sm opacity-90 leading-relaxed">
                {banner.public_message}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
