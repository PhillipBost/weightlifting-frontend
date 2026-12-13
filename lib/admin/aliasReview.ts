export const ALIAS_REVIEW_CATEGORIES = [
  'alias_decouple_review',
  'usaw_transitive_collision',
] as const;

export const ALIAS_REVIEW_FILTER = 'alias_decouple';

export const IDENTITY_CONFLICT_CATEGORIES = [
  'shared_membership_number',
  'conflicting_shard_write',
] as const;

export const IDENTITY_CONFLICT_FILTER = 'identity_conflict';

export const ALIAS_REVIEW_BACKEND_ERROR_CODE =
  'ALIAS_REVIEW_RESOLUTION_ENDPOINT_REQUIRED';

export const ALIAS_REVIEW_BACKEND_REQUIRED_MESSAGE =
  'Alias separation reviews must be resolved through the transactional alias resolver endpoint (/api/admin/review-queue/resolve-alias) with an explicit action and reason. No records were changed.';

export const RESOLVE_ALIAS_REVIEW_RPC = 'resolve_alias_review';

export type AliasReviewCategory =
  (typeof ALIAS_REVIEW_CATEGORIES)[number];

export type IdentityConflictCategory =
  (typeof IDENTITY_CONFLICT_CATEGORIES)[number];

export type AliasReviewAction = 'APPROVE_SEPARATION' | 'VERIFY_NO_CHANGE';

export function isAliasReviewCategory(
  category: unknown
): category is AliasReviewCategory {
  return (
    typeof category === 'string' &&
    ALIAS_REVIEW_CATEGORIES.some((candidate) => candidate === category)
  );
}

export function isIdentityConflictCategory(
  category: unknown
): category is IdentityConflictCategory {
  return (
    typeof category === 'string' &&
    IDENTITY_CONFLICT_CATEGORIES.some((candidate) => candidate === category)
  );
}

export interface AliasEdgeSnapshot {
  alias_id?: string | number | null;
  usaw_lifter_id?: string | number | null;
  iwf_db_lifter_id?: string | number | null;
  iwf_db_lifter_id_2?: string | number | null;
  owlcms_lifter_id?: string | number | null;
  owlcms_lifter_id_2?: string | number | null;
  match_confidence?: string | number | null;
  manual_override?: boolean | null;
  created_at?: string | null;
  updated_at?: string | null;
  matching_evaluations?: unknown[];
}

export interface ResolveAliasReviewResult {
  success: boolean;
  review_id?: string;
  action?: AliasReviewAction;
  ticket_status?: 'resolved' | 'verified_no_change' | 'under_review' | null;
  removed_alias?: Record<string, unknown> | null;
  affected_entities?: {
    usaw?: number[];
    iwf?: number[];
    owlcms?: number[];
  };
  shards_enqueued?: number;
  evaluations_blacklisted?: number;
  result?: Record<string, unknown>;
  error?: string;
}
