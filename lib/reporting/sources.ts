import { DATA_SOURCE_SLUG_REGEX, type DataSourceSlug } from '@/lib/reporting/types';
import { getOfficialIwfMeetUrl } from '@/lib/utils/iwf-urls';

export interface DataSourceRegistryEntry {
  slug: DataSourceSlug;
  displayName: string;
  shortBadge: string;
  badgeClasses: string;
  buildAthletePath: (id: string | number) => string;
  buildMeetPath: (id: string | number) => string;
  buildExternalMeetUrl?: (
    id: string | number,
    dateOrYear?: string | number | Date | null
  ) => string | null;
}

const KNOWN_DATA_SOURCES: Record<string, DataSourceRegistryEntry> = {
  usaw: {
    slug: 'usaw',
    displayName: 'USA Weightlifting',
    shortBadge: 'USAW',
    badgeClasses:
      'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
    buildAthletePath: (id) => `/athlete/${encodeURIComponent(String(id))}`,
    buildMeetPath: (id) => `/meet/${encodeURIComponent(String(id))}`,
  },
  iwf: {
    slug: 'iwf',
    displayName: 'International Weightlifting Federation',
    shortBadge: 'IWF',
    badgeClasses:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    buildAthletePath: (id) =>
      `/athlete/iwf/${encodeURIComponent(String(id).replace(/^iwf-/i, ''))}`,
    buildMeetPath: (id) =>
      `/meet/iwf/${encodeURIComponent(String(id).replace(/^iwf-/i, ''))}`,
    buildExternalMeetUrl: (id, dateOrYear) =>
      getOfficialIwfMeetUrl(id, dateOrYear),
  },
  owlcms: {
    slug: 'owlcms',
    displayName: 'OWLCMS',
    shortBadge: 'OWLCMS',
    badgeClasses:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    buildAthletePath: (id) =>
      `/athlete/owlcms/${encodeURIComponent(String(id).replace(/^owlcms-/i, ''))}`,
    buildMeetPath: (id) =>
      `/meet/owlcms/${encodeURIComponent(String(id).replace(/^owlcms-/i, ''))}`,
  },
};

export function normalizeDataSource(raw?: string | null): DataSourceSlug {
  const cleaned = (raw || 'usaw').trim().toLowerCase();
  if (cleaned === 'usa weightlifting') return 'usaw';
  if (cleaned === 'international' || cleaned === 'international (iwf)') {
    return 'iwf';
  }
  return cleaned;
}

export function isValidDataSourceSlug(slug: string): boolean {
  return DATA_SOURCE_SLUG_REGEX.test(slug);
}

/**
 * Returns registry metadata for known data sources and degrades gracefully
 * for future national governing body or federation slugs.
 */
export function getDataSourceConfig(rawSlug?: string | null): DataSourceRegistryEntry {
  const slug = normalizeDataSource(rawSlug);
  if (KNOWN_DATA_SOURCES[slug]) {
    return KNOWN_DATA_SOURCES[slug];
  }

  const upper = slug.toUpperCase() || 'SOURCE';
  return {
    slug,
    displayName: upper,
    shortBadge: upper,
    badgeClasses:
      'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    buildAthletePath: (id) =>
      `/athlete/${encodeURIComponent(slug)}/${encodeURIComponent(String(id))}`,
    buildMeetPath: (id) =>
      `/meet/${encodeURIComponent(slug)}/${encodeURIComponent(String(id))}`,
  };
}

export function listKnownDataSources(): DataSourceRegistryEntry[] {
  return Object.values(KNOWN_DATA_SOURCES);
}
