'use client';

import React, { useState, useEffect, useRef } from 'react';
import { CalendarDays, Loader2, Search, User, X } from 'lucide-react';
import { iwfAthleteSearch } from '@/lib/search/iwfAthleteSearch';
import { usawAthleteSearch } from '@/lib/search/usawAthleteSearch';
import { usawMeetSearch } from '@/lib/search/usawMeetSearch';
import { iwfMeetSearch } from '@/lib/search/iwfMeetSearch';
import { stripPunctuation } from '@/lib/search/searchUtils';
import { getDataSourceConfig } from '@/lib/reporting/sources';
import type { RelatedEntityRef } from '@/lib/reporting/types';

interface OmnisearchEntityPickerProps {
  allowedTypes: ('athlete' | 'meet')[];
  selected: RelatedEntityRef[];
  onChange: (next: RelatedEntityRef[]) => void;
  placeholder?: string;
}

export function OmnisearchEntityPicker({
  allowedTypes,
  selected,
  onChange,
  placeholder,
}: OmnisearchEntityPickerProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<RelatedEntityRef[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const allowAthletes = allowedTypes.includes('athlete');
  const allowMeets = allowedTypes.includes('meet');

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      const cleaned = stripPunctuation(trimmed);
      const searchOptions = { prefix: true, fuzzy: 0.2, limit: 8 };

      try {
        const initTasks: Promise<any>[] = [
          fetch(`/api/owlcms/search?q=${encodeURIComponent(cleaned)}`, {
            cache: 'no-store',
          })
            .then((r) => r.json())
            .catch(() => ({ athletes: [], meets: [] })),
        ];
        if (allowAthletes) {
          initTasks.push(usawAthleteSearch.init(), iwfAthleteSearch.init());
        }
        if (allowMeets) {
          initTasks.push(usawMeetSearch.init(), iwfMeetSearch.init());
        }

        const [owlcmsRes] = await Promise.all(initTasks);
        if (cancelled) return;

        const candidates: RelatedEntityRef[] = [];

        if (allowAthletes) {
          const usawHits = usawAthleteSearch.search(cleaned, searchOptions);
          for (const r of usawHits.slice(0, 6)) {
            const entityId = r.membership_number
              ? String(r.membership_number)
              : `u-${r.id}`;
            const loc = [r.club, r.wso].filter(Boolean).join(' • ');
            candidates.push({
              data_source: 'usaw',
              entity_type: 'athlete',
              entity_id: entityId,
              label: r.name,
              sub_label: [r.gender, loc, r.membership_number ? `#${r.membership_number}` : `Lifter #${r.id}`]
                .filter(Boolean)
                .join(' • '),
              url: `/athlete/${entityId}`,
            });
          }

          const iwfHits = iwfAthleteSearch.search(cleaned, searchOptions);
          for (const r of iwfHits.slice(0, 6)) {
            const entityId = String(r.iwfId || r.id);
            candidates.push({
              data_source: 'iwf',
              entity_type: 'athlete',
              entity_id: entityId,
              label: r.name,
              sub_label: [r.gender, r.country, `#${entityId}`]
                .filter(Boolean)
                .join(' • '),
              url: `/athlete/iwf/${entityId}`,
            });
          }

          for (const r of (owlcmsRes?.athletes || []).slice(0, 5)) {
            const entityId = String(r.lifter_id);
            candidates.push({
              data_source: 'owlcms',
              entity_type: 'athlete',
              entity_id: entityId,
              label: r.athlete_name,
              sub_label: [r.gender, r.club_name, r.country_code, `#${entityId}`]
                .filter(Boolean)
                .join(' • '),
              url: `/athlete/owlcms/${entityId}`,
            });
          }
        }

        if (allowMeets) {
          const usawMeets = usawMeetSearch.search(cleaned, searchOptions);
          for (const r of usawMeets.slice(0, 5)) {
            const year = r.date ? new Date(r.date).getFullYear() : '';
            candidates.push({
              data_source: 'usaw',
              entity_type: 'meet',
              entity_id: String(r.id),
              label: r.name,
              sub_label: [year, r.city, r.state].filter(Boolean).join(' • '),
              url: `/meet/${r.id}`,
            });
          }

          const iwfMeets = iwfMeetSearch.search(cleaned, searchOptions);
          for (const r of iwfMeets.slice(0, 5)) {
            const year = r.date ? new Date(r.date).getFullYear() : '';
            candidates.push({
              data_source: 'iwf',
              entity_type: 'meet',
              entity_id: String(r.id),
              label: r.name,
              sub_label: [year, r.city, r.country].filter(Boolean).join(' • '),
              url: `/meet/iwf/${r.id}`,
            });
          }

          for (const r of (owlcmsRes?.meets || []).slice(0, 4)) {
            const year = r.start_date
              ? new Date(r.start_date).getFullYear()
              : '';
            candidates.push({
              data_source: 'owlcms',
              entity_type: 'meet',
              entity_id: String(r.meet_id),
              label: r.meet_name,
              sub_label: [year, r.city, r.country].filter(Boolean).join(' • '),
              url: `/meet/owlcms/${r.meet_id}`,
            });
          }
        }

        // Deduplicate & exclude already selected
        const seen = new Set(
          selected.map((s) => `${s.data_source}:${s.entity_type}:${s.entity_id}`)
        );
        const deduped = candidates.filter((c) => {
          const k = `${c.data_source}:${c.entity_type}:${c.entity_id}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });

        setResults(deduped.slice(0, 12));
        setIsOpen(true);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, allowAthletes, allowMeets, selected]);

  const handleSelect = (item: RelatedEntityRef) => {
    onChange([...selected, item]);
    setQuery('');
    setResults([]);
    setIsOpen(false);
  };

  const handleRemove = (idx: number) => {
    onChange(selected.filter((_, i) => i !== idx));
  };

  const defaultPlaceholder =
    allowAthletes && allowMeets
      ? 'Search OWLanalytics athletes or meets to link...'
      : allowAthletes
        ? 'Search OWLanalytics athlete profiles to link...'
        : 'Search OWLanalytics meets to link...';

  return (
    <div ref={containerRef} className="space-y-2">
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((ref, idx) => {
            const src = getDataSourceConfig(ref.data_source);
            return (
              <span
                key={`${ref.data_source}:${ref.entity_type}:${ref.entity_id}`}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs bg-app-tertiary border border-app-primary text-app-primary"
              >
                {ref.entity_type === 'meet' ? (
                  <CalendarDays className="w-3 h-3 text-app-tertiary dark:text-app-muted shrink-0" />
                ) : (
                  <User className="w-3 h-3 text-app-tertiary dark:text-app-muted shrink-0" />
                )}
                <span
                  className={`px-1 py-0.5 rounded text-[10px] font-semibold border ${src.badgeClasses}`}
                >
                  {src.shortBadge}
                </span>
                <span className="truncate max-w-[180px] font-medium">
                  {ref.label}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemove(idx)}
                  className="text-app-tertiary dark:text-app-muted hover:text-rose-900 dark:hover:text-rose-500 transition-colors cursor-pointer"
                  aria-label={`Remove ${ref.label}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-app-tertiary dark:text-app-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => {
            if (results.length > 0) setIsOpen(true);
          }}
          placeholder={placeholder || defaultPlaceholder}
          className="w-full pl-8 pr-8 py-1.5 text-xs rounded-lg bg-app-primary border border-app-secondary text-app-primary placeholder:text-app-tertiary dark:placeholder:text-app-muted focus:outline-none focus:ring-2 focus:ring-amber-500/50"
        />
        {isSearching && (
          <Loader2 className="w-3.5 h-3.5 text-app-tertiary dark:text-app-muted animate-spin absolute right-2.5 top-1/2 -translate-y-1/2" />
        )}

        {isOpen && query.trim().length >= 2 && (
          <div className="absolute left-0 right-0 top-full mt-1 z-50 max-h-56 overflow-y-auto rounded-lg border border-app-primary bg-app-secondary shadow-xl divide-y divide-[color:var(--border-secondary)]">
            {results.length === 0 && !isSearching ? (
              <div className="p-2.5 text-xs text-app-tertiary dark:text-app-muted">
                No matching records found. You can describe an unlisted athlete
                or competition in the notes below.
              </div>
            ) : (
              results.map((item) => {
                const src = getDataSourceConfig(item.data_source);
                return (
                  <button
                    key={`${item.data_source}:${item.entity_type}:${item.entity_id}`}
                    type="button"
                    onClick={() => handleSelect(item)}
                    className="w-full text-left px-3 py-2 hover:bg-app-tertiary transition-colors flex items-start gap-2 cursor-pointer"
                  >
                    {item.entity_type === 'meet' ? (
                      <CalendarDays className="w-3.5 h-3.5 mt-0.5 text-app-tertiary dark:text-app-muted shrink-0" />
                    ) : (
                      <User className="w-3.5 h-3.5 mt-0.5 text-app-tertiary dark:text-app-muted shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-app-primary truncate">
                          {item.label}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${src.badgeClasses}`}
                        >
                          {src.shortBadge}
                        </span>
                      </div>
                      {item.sub_label && (
                        <div className="text-[11px] text-app-tertiary dark:text-app-muted truncate">
                          {item.sub_label}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
