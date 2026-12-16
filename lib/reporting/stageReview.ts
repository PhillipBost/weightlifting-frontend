import { ALIAS_REVIEW_FILTER, IDENTITY_CONFLICT_FILTER } from '@/lib/admin/aliasReview';

export type StageableReviewCategory =
  | 'duplicate_profile'
  | 'name_change_merge'
  | 'data_hygiene_typo'
  | 'cross_federation'
  | 'alias_decouple_review'
  | 'homonym_split'
  | 'iwf_duplicate';

export type SupportedAthleteSource = 'usaw' | 'iwf' | 'owlcms';

export interface StageableReviewStreamMeta {
  category: StageableReviewCategory;
  dashboardFilter: string;
  label: string;
  shortDescription: string;
  requiresSecondAthlete: boolean;
  supportsSecondAthlete: boolean;
  allowedPrimarySources: SupportedAthleteSource[];
}

export const STAGEABLE_REVIEW_CATEGORIES: readonly StageableReviewCategory[] = [
  'duplicate_profile',
  'name_change_merge',
  'data_hygiene_typo',
  'cross_federation',
  'alias_decouple_review',
  'homonym_split',
  'iwf_duplicate',
] as const;

export type ConflictAlertPromotionCategory =
  | 'duplicate_profile'
  | 'name_change_merge'
  | 'data_hygiene_typo'
  | 'homonym_split'
  | 'alias_decouple_review';

export const CONFLICT_ALERT_PROMOTION_CATEGORIES: readonly ConflictAlertPromotionCategory[] = [
  'duplicate_profile',
  'name_change_merge',
  'data_hygiene_typo',
  'homonym_split',
  'alias_decouple_review',
] as const;

export const STAGEABLE_REVIEW_STREAMS: readonly StageableReviewStreamMeta[] = [
  {
    category: 'duplicate_profile',
    dashboardFilter: 'duplicate_profile',
    label: 'USAW Fractured Athlete Profiles',
    shortDescription:
      'Consolidate two USAW database records for the same lifter onto one canonical profile.',
    requiresSecondAthlete: true,
    supportsSecondAthlete: true,
    allowedPrimarySources: ['usaw'],
  },
  {
    category: 'name_change_merge',
    dashboardFilter: 'name_change_merge',
    label: 'USAW Athlete Name Changes',
    shortDescription:
      'Merge a former-name USAW profile into the updated official name with historical name provenance.',
    requiresSecondAthlete: true,
    supportsSecondAthlete: true,
    allowedPrimarySources: ['usaw'],
  },
  {
    category: 'data_hygiene_typo',
    dashboardFilter: 'data_hygiene_typo',
    label: 'Name Typo Corrections (USAW / OWLCMS / IWF)',
    shortDescription:
      'Correct a misspelled athlete name: single-profile canonical override for OWLCMS/IWF or record merge for USAW.',
    requiresSecondAthlete: false,
    supportsSecondAthlete: true,
    allowedPrimarySources: ['usaw', 'iwf', 'owlcms'],
  },
  {
    category: 'cross_federation',
    dashboardFilter: 'cross_federation',
    label: 'Cross-Federation Athlete Linking',
    shortDescription:
      'Link two profiles for the same athlete across USAW, IWF, and OWLCMS via athlete_aliases.',
    requiresSecondAthlete: true,
    supportsSecondAthlete: true,
    allowedPrimarySources: ['usaw', 'iwf', 'owlcms'],
  },
  {
    category: 'alias_decouple_review',
    dashboardFilter: ALIAS_REVIEW_FILTER,
    label: 'Alias Separation Reviews',
    shortDescription:
      'Decouple an incorrect cross-federation alias edge while preserving each distinct athlete.',
    requiresSecondAthlete: false,
    supportsSecondAthlete: false,
    allowedPrimarySources: ['usaw', 'iwf', 'owlcms'],
  },
  {
    category: 'homonym_split',
    dashboardFilter: 'homonym_split',
    label: 'USAW Athletes Sharing a Name',
    shortDescription:
      'Stage a shared-name USAW profile so results can be partitioned across distinct lifters.',
    requiresSecondAthlete: false,
    supportsSecondAthlete: true,
    allowedPrimarySources: ['usaw'],
  },
  {
    category: 'iwf_duplicate',
    dashboardFilter: 'iwf_duplicate',
    label: 'IWF Multi-Result Athlete Reviews',
    shortDescription:
      'Link or split two IWF profiles (IWF ↔ IWF) or review same-meet duplicate IWF results.',
    requiresSecondAthlete: false,
    supportsSecondAthlete: true,
    allowedPrimarySources: ['iwf'],
  },
] as const;

export function isStageableReviewCategory(
  value: unknown
): value is StageableReviewCategory {
  return (
    typeof value === 'string' &&
    (STAGEABLE_REVIEW_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isConflictAlertPromotionCategory(
  value: unknown
): value is ConflictAlertPromotionCategory {
  return (
    typeof value === 'string' &&
    (CONFLICT_ALERT_PROMOTION_CATEGORIES as readonly string[]).includes(value)
  );
}

export const CONFLICT_ALERT_PROMOTION_STREAMS: readonly StageableReviewStreamMeta[] =
  STAGEABLE_REVIEW_STREAMS.filter((s) =>
    isConflictAlertPromotionCategory(s.category)
  );

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[][] = [];
  for (let i = 0; i <= m; i++) d[i] = [i];
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return d[m][n];
}

export function recommendConflictPromotionStream(params: {
  conflictReason?: string | null;
  primaryName?: string | null;
  secondaryName?: string | null;
}): ConflictAlertPromotionCategory {
  if (params.conflictReason === 'unverified_multi_internal_id_shard') {
    return 'alias_decouple_review';
  }

  const p = String(params.primaryName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const s = String(params.secondaryName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  if (!p || !s) return 'duplicate_profile';
  if (p === s) return 'duplicate_profile';
  if (p.includes('@') || s.includes('@') || /\d/.test(p) || /\d/.test(s)) {
    return 'data_hygiene_typo';
  }

  const pParts = p.split(' ');
  const sParts = s.split(' ');
  if (pParts.length > 1 && sParts.length > 1 && pParts[0] === sParts[0]) {
    const pLast = pParts.slice(1).join(' ');
    const sLast = sParts.slice(1).join(' ');
    if (
      Math.abs(pLast.length - sLast.length) <= 2 &&
      (pLast.includes(sLast) || sLast.includes(pLast))
    ) {
      return 'data_hygiene_typo';
    }
    if (levenshteinDistance(pLast, sLast) <= 1) {
      return 'data_hygiene_typo';
    }
  }

  return 'name_change_merge';
}

export function getReviewDashboardFilterForCategory(category: string): string {
  if (
    category === 'alias_decouple_review' ||
    category === 'usaw_transitive_collision'
  ) {
    return ALIAS_REVIEW_FILTER;
  }
  if (
    category === 'shared_membership_number' ||
    category === 'conflicting_shard_write'
  ) {
    return IDENTITY_CONFLICT_FILTER;
  }
  return category;
}

export function getReviewCategoryLabel(category: string): string {
  const match = STAGEABLE_REVIEW_STREAMS.find((s) => s.category === category);
  if (match) return match.label;
  if (category === 'usaw_transitive_collision') return 'Alias Separation Reviews';
  if (
    category === 'shared_membership_number' ||
    category === 'conflicting_shard_write'
  ) {
    return 'Membership & Shard Conflict Alerts';
  }
  return category;
}

export function recommendReviewStream(params: {
  pageSource: string;
  pageEntityType: string;
  issueCategory?: string | null;
  secondarySource?: string | null;
  targetEntityType?: string | null;
  hasMeetId?: boolean;
}): StageableReviewCategory {
  const pageSrc = String(params.pageSource || '').toLowerCase();
  const secSrc = params.secondarySource
    ? String(params.secondarySource).toLowerCase()
    : null;
  const issueCat = params.issueCategory || '';
  const targetType = params.targetEntityType || '';

  if (pageSrc === 'usaw' && secSrc === 'usaw') {
    if (issueCat === 'name_spelling') return 'name_change_merge';
    if (issueCat === 'combined_same_name_athletes') return 'homonym_split';
    return 'duplicate_profile';
  }

  if (
    secSrc &&
    secSrc !== pageSrc &&
    ['usaw', 'iwf', 'owlcms'].includes(pageSrc) &&
    ['usaw', 'iwf', 'owlcms'].includes(secSrc)
  ) {
    if (issueCat === 'combined_same_name_athletes') {
      return 'alias_decouple_review';
    }
    return 'cross_federation';
  }

  if (
    (pageSrc === 'owlcms' || pageSrc === 'iwf') &&
    issueCat === 'name_spelling' &&
    !secSrc
  ) {
    return 'data_hygiene_typo';
  }

  if (pageSrc === 'iwf') {
    if (secSrc === 'iwf' || params.hasMeetId || issueCat === 'duplicate_result') {
      return 'iwf_duplicate';
    }
    if (issueCat === 'combined_same_name_athletes') {
      return 'alias_decouple_review';
    }
    return 'iwf_duplicate';
  }

  if (issueCat === 'combined_same_name_athletes') {
    if (targetType === 'external_profile_link') {
      return 'alias_decouple_review';
    }
    if (pageSrc === 'usaw') {
      return 'homonym_split';
    }
    return 'alias_decouple_review';
  }

  if (pageSrc === 'usaw') return 'duplicate_profile';
  if (pageSrc === 'owlcms') return 'cross_federation';
  return 'duplicate_profile';
}

export function orderUsawConsolidationPair<
  T extends {
    lifter_id: number;
    membership_number?: string | null;
    internal_id?: number | null;
  },
>(a: T, b: T): { donor: T; survivor: T } {
  const aHasMem = Boolean(
    a.membership_number && String(a.membership_number).trim().length > 0
  );
  const bHasMem = Boolean(
    b.membership_number && String(b.membership_number).trim().length > 0
  );

  if (aHasMem !== bHasMem) {
    return aHasMem ? { donor: b, survivor: a } : { donor: a, survivor: b };
  }

  const aHasInternal = Boolean(a.internal_id);
  const bHasInternal = Boolean(b.internal_id);
  if (aHasInternal !== bHasInternal) {
    return aHasInternal ? { donor: b, survivor: a } : { donor: a, survivor: b };
  }

  return { donor: a, survivor: b };
}
