/**
 * End-User Issue Flagging, Ticketing & Public Record Annotations Types
 * Aligned 1:1 with PostgreSQL schema:
 * - public.issue_tickets
 * - public.issue_ticket_items
 * - public.issue_ticket_events
 * - public.public_record_annotations
 */

export type DataSourceSlug = string;

export const DATA_SOURCE_SLUG_REGEX = /^[a-z0-9_-]{2,32}$/;

export type TicketType = 'data_correction' | 'privacy_request';

export type TicketStatus =
  | 'open'
  | 'under_review'
  | 'needs_info'
  | 'resolved'
  | 'verified_no_change';

export const TICKET_STATUS_VALUES: readonly TicketStatus[] = [
  'open',
  'under_review',
  'needs_info',
  'resolved',
  'verified_no_change',
] as const;

export const TICKET_STATUS_META: Record<
  TicketStatus,
  {
    label: string;
    description: string;
    badgeClasses: string;
    accentBorder: string;
  }
> = {
  open: {
    label: 'Open',
    description: 'Submitted and awaiting initial review.',
    badgeClasses:
      'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
    accentBorder: 'border-l-sky-500',
  },
  under_review: {
    label: 'Under Review',
    description: 'Actively being verified against official competition records.',
    badgeClasses:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    accentBorder: 'border-l-amber-500',
  },
  needs_info: {
    label: 'Needs Information',
    description: 'Additional context or official documentation is needed.',
    badgeClasses:
      'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
    accentBorder: 'border-l-purple-500',
  },
  resolved: {
    label: 'Resolved',
    description: 'Reviewed and updated in the database.',
    badgeClasses:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    accentBorder: 'border-l-emerald-500',
  },
  verified_no_change: {
    label: 'Verified (No Change Needed)',
    description: 'Verified against official competition records; existing data stands.',
    badgeClasses:
      'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    accentBorder: 'border-l-slate-400',
  },
};

export type PageEntityType = 'athlete' | 'meet';

export type TargetEntityType =
  | 'athlete_profile'
  | 'athlete_name'
  | 'athlete_metadata'
  | 'external_profile_link'
  | 'meet_metadata'
  | 'competition_result'
  | 'missing_result';

export const TARGET_ENTITY_TYPE_VALUES: readonly TargetEntityType[] = [
  'athlete_profile',
  'athlete_name',
  'athlete_metadata',
  'external_profile_link',
  'meet_metadata',
  'competition_result',
  'missing_result',
] as const;

export type DataCorrectionIssueCategory =
  | 'incorrect_result_data'
  | 'combined_same_name_athletes'
  | 'split_athlete_profiles'
  | 'name_spelling'
  | 'missing_results'
  | 'duplicate_result'
  | 'other';

export type PrivacyIssueCategory = 'privacy_rectification' | 'privacy_erasure';

export type IssueCategory = DataCorrectionIssueCategory | PrivacyIssueCategory;

export const ALL_ISSUE_CATEGORIES: readonly IssueCategory[] = [
  'incorrect_result_data',
  'combined_same_name_athletes',
  'split_athlete_profiles',
  'name_spelling',
  'missing_results',
  'duplicate_result',
  'other',
  'privacy_rectification',
  'privacy_erasure',
] as const;

export const DATA_CORRECTION_ISSUE_OPTIONS: ReadonlyArray<{
  value: DataCorrectionIssueCategory;
  label: string;
  description: string;
  pickerTypes?: ('athlete' | 'meet')[];
  pickerPrompt?: string;
}> = [
  {
    value: 'incorrect_result_data',
    label: 'Incorrect competition result details',
    description: 'Wrong snatch, clean & jerk, total, bodyweight, division, or weight class.',
    pickerTypes: ['athlete', 'meet'],
    pickerPrompt: 'Optionally link a related athlete or meet',
  },
  {
    value: 'combined_same_name_athletes',
    label: 'Two same-name athletes combined on one profile',
    description: 'Results from two different athletes with similar names appear together.',
    pickerTypes: ['athlete'],
    pickerPrompt: 'Optionally select another athlete profile if it already exists',
  },
  {
    value: 'split_athlete_profiles',
    label: 'One athlete split across multiple profiles',
    description: 'This athlete has competition results split across two or more profiles.',
    pickerTypes: ['athlete'],
    pickerPrompt: 'Search and attach the other athlete profile(s)',
  },
  {
    value: 'name_spelling',
    label: 'Name spelling, formatting, or name change / former name',
    description: 'Misspelled name, accent/diacritic issue, or suggest a former / changed name (with optional years).',
  },
  {
    value: 'missing_results',
    label: 'Missing competition result(s)',
    description: 'A competition or individual result is missing from this page.',
    pickerTypes: ['meet'],
    pickerPrompt: 'Search and attach the missing meet (if listed on OWLanalytics)',
  },
  {
    value: 'duplicate_result',
    label: 'Duplicate competition result',
    description: 'The same competition result appears more than once.',
  },
  {
    value: 'other',
    label: 'Other data issue',
    description: 'Any other error or discrepancy not listed above (please describe).',
    pickerTypes: ['athlete', 'meet'],
    pickerPrompt: 'Optionally link an associated athlete or meet',
  },
];

export interface ContextualIssueOption {
  value: DataCorrectionIssueCategory;
  label: string;
  description: string;
  pickerTypes?: ('athlete' | 'meet')[];
  pickerPrompt?: string;
}

/**
 * Returns context-appropriate issue categories for a given target_entity_type
 * and page_entity_type, mapping strictly onto valid PostgreSQL issue_category values.
 */
export function getIssueOptionsForTarget(
  targetType: TargetEntityType,
  pageType?: PageEntityType
): ContextualIssueOption[] {
  switch (targetType) {
    case 'meet_metadata':
      return [
        {
          value: 'incorrect_result_data',
          label: 'Incorrect meet details',
          description:
            'Wrong meet name, date, location, elevation, level, or official results link.',
        },
        {
          value: 'duplicate_result',
          label: 'Duplicate competition / meet',
          description: 'This competition appears more than once in the database.',
          pickerTypes: ['meet'],
          pickerPrompt: 'Optionally search and link the duplicate meet',
        },
        {
          value: 'missing_results',
          label: 'Missing results or divisions from this meet',
          description:
            'One or more divisions, sessions, or athletes are missing from this competition.',
          pickerTypes: ['athlete'],
          pickerPrompt: 'Optionally search and link a missing athlete',
        },
        {
          value: 'other',
          label: 'Other meet issue',
          description: 'Any other error or discrepancy with this meet page.',
        },
      ];

    case 'competition_result':
      return [
        {
          value: 'incorrect_result_data',
          label: 'Incorrect competition result details',
          description:
            'Wrong snatch, clean & jerk, total, bodyweight, division, or weight class.',
        },
        {
          value: 'combined_same_name_athletes',
          label: 'Wrong athlete / same-name athletes combined',
          description:
            'This competition result is attributed to the wrong athlete.',
          pickerTypes: ['athlete'],
          pickerPrompt:
            'Optionally search and attach the correct athlete profile',
        },
        {
          value: 'duplicate_result',
          label: 'Duplicate competition result',
          description: 'This competition result appears more than once.',
        },
        {
          value: 'name_spelling',
          label: 'Athlete name spelling or formatting',
          description:
            'Misspelled name, accent/diacritic issue, or name change.',
        },
        {
          value: 'other',
          label: 'Other result issue',
          description: 'Any other discrepancy on this competition result.',
          pickerTypes: ['athlete', 'meet'],
          pickerPrompt: 'Optionally link a related athlete or meet',
        },
      ];

    case 'athlete_name':
      return [
        {
          value: 'name_spelling',
          label: 'Name spelling, formatting, or name change / former name',
          description:
            'Misspelled name, accent/diacritic issue, or suggest a former / changed name (with optional years).',
        },
        {
          value: 'combined_same_name_athletes',
          label: 'Two same-name athletes combined on one profile',
          description:
            'Results from two different athletes with similar names appear together.',
          pickerTypes: ['athlete'],
          pickerPrompt:
            'Optionally select another athlete profile if it already exists',
        },
        {
          value: 'split_athlete_profiles',
          label: 'One athlete split across multiple profiles',
          description:
            'This athlete has competition results split across two or more profiles.',
          pickerTypes: ['athlete'],
          pickerPrompt: 'Search and attach the other athlete profile(s)',
        },
        {
          value: 'other',
          label: 'Other profile name issue',
          description: 'Any other issue with this athlete name.',
        },
      ];

    case 'athlete_metadata':
      return [
        {
          value: 'incorrect_result_data',
          label: 'Incorrect profile metadata',
          description:
            'Wrong birth year, gender, barbell club, WSO, country, or membership details.',
        },
        {
          value: 'combined_same_name_athletes',
          label: 'Two same-name athletes combined on one profile',
          description:
            'Results from two different athletes with similar names appear together.',
          pickerTypes: ['athlete'],
          pickerPrompt:
            'Optionally select another athlete profile if it already exists',
        },
        {
          value: 'split_athlete_profiles',
          label: 'One athlete split across multiple profiles',
          description:
            'This athlete has competition results split across two or more profiles.',
          pickerTypes: ['athlete'],
          pickerPrompt: 'Search and attach the other athlete profile(s)',
        },
        {
          value: 'other',
          label: 'Other profile metadata issue',
          description: 'Any other issue with this profile metadata.',
        },
      ];

    case 'external_profile_link':
      return [
        {
          value: 'combined_same_name_athletes',
          label: 'This official profile belongs to another athlete',
          description:
            'This specific external profile is connected to the combined profile but belongs to a different athlete with the same name.',
          pickerTypes: ['athlete'],
          pickerPrompt:
            'Optionally select the athlete profile that owns this external link',
        },
        {
          value: 'incorrect_result_data',
          label: 'Incorrect official profile link',
          description:
            'The external profile URL points to the wrong athlete or is otherwise incorrect.',
        },
        {
          value: 'other',
          label: 'Other external profile issue',
          description:
            'Any other problem with this specific official profile link.',
        },
      ];

    case 'missing_result':
      return [
        {
          value: 'missing_results',
          label:
            pageType === 'meet'
              ? 'Missing athlete or division result(s)'
              : 'Missing competition result(s)',
          description:
            pageType === 'meet'
              ? 'An athlete or division result is missing from this meet.'
              : 'A competition or result is missing from this athlete profile.',
          pickerTypes: pageType === 'meet' ? ['athlete'] : ['meet'],
          pickerPrompt:
            pageType === 'meet'
              ? 'Search and attach the missing athlete (if listed on OWLanalytics)'
              : 'Search and attach the missing meet (if listed on OWLanalytics)',
        },
      ];

    case 'athlete_profile':
    default:
      return [
        {
          value: 'combined_same_name_athletes',
          label: 'Two same-name athletes combined on one profile',
          description:
            'Results from two different athletes with similar names appear together.',
          pickerTypes: ['athlete'],
          pickerPrompt:
            'Optionally select another athlete profile if it already exists',
        },
        {
          value: 'split_athlete_profiles',
          label: 'One athlete split across multiple profiles',
          description:
            'This athlete has competition results split across two or more profiles.',
          pickerTypes: ['athlete'],
          pickerPrompt: 'Search and attach the other athlete profile(s)',
        },
        {
          value: 'name_spelling',
          label: 'Athlete name spelling or formatting',
          description:
            'Misspelled name, accent/diacritic issue, or name change.',
        },
        {
          value: 'missing_results',
          label: 'Missing competition result(s)',
          description: 'A competition or individual result is missing.',
          pickerTypes: ['meet'],
          pickerPrompt: 'Search and attach the missing meet (if listed on OWLanalytics)',
        },
        {
          value: 'other',
          label: 'Other profile issue',
          description: 'Any other error or discrepancy on this profile.',
          pickerTypes: ['athlete', 'meet'],
          pickerPrompt: 'Optionally link a related athlete or meet',
        },
      ];
  }
}

/**
 * Returns the intersection of valid issue options shared across all staged items
 * so the Batch Categorization bar never assigns an invalid category to a target.
 */
export function getSharedBatchOptions(
  items: StagedFlagTarget[],
  pageType?: PageEntityType
): ContextualIssueOption[] {
  if (items.length < 2) return [];
  const firstOptions = getIssueOptionsForTarget(
    items[0].target_entity_type,
    pageType
  );
  return firstOptions.filter((opt) =>
    items.slice(1).every((item) =>
      getIssueOptionsForTarget(item.target_entity_type, pageType).some(
        (o) => o.value === opt.value
      )
    )
  );
}

export const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = {
  incorrect_result_data: 'Incorrect competition result details',
  combined_same_name_athletes: 'Two same-name athletes combined',
  split_athlete_profiles: 'One athlete split across profiles',
  name_spelling: 'Name spelling / name change',
  missing_results: 'Missing competition result(s)',
  duplicate_result: 'Duplicate competition result',
  other: 'Other data issue',
  privacy_rectification: 'Privacy rectification request',
  privacy_erasure: 'Privacy erasure request',
};

export type TicketEventType =
  | 'submitted'
  | 'status_changed'
  | 'resolution_posted'
  | 'annotation_published'
  | 'annotation_removed'
  | 'internal_note_added';

export type AnnotationType =
  | 'under_review'
  | 'result_omitted'
  | 'result_corrected'
  | 'notice';

export const ANNOTATION_TYPE_VALUES: readonly AnnotationType[] = [
  'under_review',
  'result_omitted',
  'result_corrected',
  'notice',
] as const;

export const ANNOTATION_TYPE_META: Record<
  AnnotationType,
  {
    label: string;
    shortBadge: string;
    defaultMessage: string;
  }
> = {
  under_review: {
    label: 'Under Review',
    shortBadge: 'Under Review',
    defaultMessage:
      'This competition record is currently under administrative review for a reported data discrepancy.',
  },
  result_omitted: {
    label: 'Result Omitted',
    shortBadge: 'Result Omitted',
    defaultMessage:
      'One or more erroneous competition results have been omitted from this page following administrative review.',
  },
  result_corrected: {
    label: 'Result Corrected',
    shortBadge: 'Corrected',
    defaultMessage:
      'Competition details on this page were corrected following administrative review.',
  },
  notice: {
    label: 'Data Notice',
    shortBadge: 'Notice',
    defaultMessage:
      'An administrative data notice applies to this record.',
  },
};

export type AnnotationDisplayScope = 'inline' | 'page_banner';

export interface RelatedEntityRef {
  data_source: DataSourceSlug;
  entity_type: 'athlete' | 'meet';
  entity_id: string;
  label: string;
  sub_label?: string;
  url: string;
}

export interface StagedFlagTarget {
  key: string;
  target_data_source: DataSourceSlug;
  target_entity_type: TargetEntityType;
  target_entity_id: string | null;
  label: string;
  sub_label?: string;
  target_snapshot: Record<string, unknown>;
  issue_category?: DataCorrectionIssueCategory;
  item_notes?: string;
  related_entities?: RelatedEntityRef[];
}

export interface PageReportingContext {
  page_data_source: DataSourceSlug;
  page_entity_type: PageEntityType;
  page_entity_id: string;
  page_url: string;
  page_title: string;
  primary_lifter_id?: string | number | null;
  primary_membership_number?: string | number | null;
  official_url?: string | null;
}

export interface PublicRecordAnnotation {
  id: string;
  ticket_id: string | null;
  data_source: DataSourceSlug;
  entity_type: 'athlete' | 'meet' | 'competition_result';
  entity_id: string;
  parent_data_source: DataSourceSlug | null;
  parent_entity_type: 'athlete' | 'meet' | null;
  parent_entity_id: string | null;
  annotation_type: AnnotationType;
  display_scope: AnnotationDisplayScope;
  public_message: string;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
  deactivated_at: string | null;
}

export interface AnnotationsPayload {
  pageBanners: PublicRecordAnnotation[];
  resultBadges: Record<string, PublicRecordAnnotation[]>;
}

export interface TicketItemRecord {
  id: string;
  ticket_id: string;
  target_data_source: DataSourceSlug;
  target_entity_type: TargetEntityType;
  target_entity_id: string | null;
  issue_category: IssueCategory;
  item_notes: string | null;
  target_snapshot: Record<string, unknown>;
  related_entities: RelatedEntityRef[];
  created_at: string;
}

export interface TicketEventRecord {
  id: string;
  ticket_id: string;
  event_type: TicketEventType;
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  public_message: string | null;
  is_public: boolean;
  actor_role?: string | null;
  created_at: string;
}

export interface PublicTicketLookupResult {
  id: string;
  ticket_number: string;
  ticket_type: TicketType;
  status: TicketStatus;
  page_data_source: DataSourceSlug;
  page_entity_type: PageEntityType;
  page_entity_id: string;
  page_url: string;
  page_title_snapshot: string | null;
  summary_notes: string | null;
  reference_url: string | null;
  public_resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  items: TicketItemRecord[];
  events: TicketEventRecord[];
}

export interface StagedReviewSummary {
  id: string;
  category: string;
  status: string;
  title: string;
  issue_ticket_item_id: string | null;
  primary_entity_type: string;
  primary_entity_id: number | null;
  candidate_entity_type: string | null;
  candidate_entity_id: number | null;
  created_at: string;
  resolved_at: string | null;
}

export interface AdminTicketRecord extends PublicTicketLookupResult {
  submitted_by_user_id: string | null;
  submitted_by_role: string | null;
  admin_internal_notes: string | null;
  resolved_by_user_id: string | null;
  annotations: PublicRecordAnnotation[];
  staged_reviews?: StagedReviewSummary[];
}

export interface AdminTicketCounts {
  open: number;
  under_review: number;
  needs_info: number;
  resolved: number;
  verified_no_change: number;
  active_total: number;
  total: number;
}

export function formatEasternTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}
