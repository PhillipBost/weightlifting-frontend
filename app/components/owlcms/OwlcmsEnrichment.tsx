'use client';

import React from 'react';
import Link from 'next/link';
import { ClipboardList, Globe, Link2, Trophy } from 'lucide-react';
import type {
  LinkedFederationMeet,
  LinkedOwlcmsMeet,
  OwlcmsResultEnrichment,
  OwlcmsSessionMetadata,
} from '../../../lib/utils/meetShard';

export type MeetEnrichmentViewMode = 'standard' | 'enriched';

function parseLocalDateComponents(raw: string | null | undefined) {
  if (!raw) return null;
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    const hours = parseInt(match[4], 10);
    const minutes = parseInt(match[5], 10);
    const seconds = match[6] ? parseInt(match[6], 10) : 0;
    const date = new Date(Date.UTC(year, month, day, hours, minutes, seconds));
    return { date, year, month, day, hours, minutes, seconds };
  }
  const d = new Date(raw);
  if (!Number.isNaN(d.getTime())) {
    return {
      date: d,
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      day: d.getUTCDate(),
      hours: d.getUTCHours(),
      minutes: d.getUTCMinutes(),
      seconds: d.getUTCSeconds(),
    };
  }
  return null;
}

function formatClockTime(hours: number, minutes: number): string {
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHours}:${minutes.toString().padStart(2, '0')} ${period}`;
}

export function formatOwlcmsSessionDisplay(
  sessionName: string | null | undefined,
  sessionMeta?: OwlcmsSessionMetadata | null
): {
  descriptor: string | null;
  weighInTimeStr: string | null;
  scheduledTimeStr: string | null;
  actualWindowStr: string | null;
} {
  if (!sessionName && !sessionMeta) {
    return { descriptor: null, weighInTimeStr: null, scheduledTimeStr: null, actualWindowStr: null };
  }

  const sName = sessionName?.trim() || (sessionMeta?.session_number != null ? `Session ${sessionMeta.session_number}` : '');
  const platform = sessionMeta?.platform_name ? `Platform ${sessionMeta.platform_name}` : null;
  const isPureNumber = /^\d+$/.test(sName);

  let descriptor: string | null = null;
  if (sessionMeta?.session_number != null) {
    if (platform) {
      descriptor = isPureNumber
        ? `Session ${sName} - ${platform}`
        : `Session ${sessionMeta.session_number} - ${platform} (${sName})`;
    } else {
      descriptor = isPureNumber
        ? `Session ${sName}`
        : `Session ${sessionMeta.session_number} (${sName})`;
    }
  } else if (platform && sName) {
    descriptor = `${platform} (${sName})`;
  } else {
    descriptor = sName || null;
  }

  const compParsed = parseLocalDateComponents(sessionMeta?.competition_time);
  const weighParsed =
    parseLocalDateComponents(sessionMeta?.weigh_in_time) ||
    (compParsed
      ? parseLocalDateComponents(new Date(compParsed.date.getTime() - 2 * 3600 * 1000).toISOString())
      : null);
  const startParsed = parseLocalDateComponents(sessionMeta?.first_snatch_time);
  const endParsed = parseLocalDateComponents(sessionMeta?.last_cj_decision_time);

  let scheduledTimeStr: string | null = null;
  if (compParsed) {
    const dateStr = compParsed.date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    scheduledTimeStr = `${dateStr} • ${formatClockTime(compParsed.hours, compParsed.minutes)}`;
  }

  const weighInTimeStr = weighParsed ? formatClockTime(weighParsed.hours, weighParsed.minutes) : null;

  let actualWindowStr: string | null = null;
  if (startParsed && endParsed) {
    const diffMs = endParsed.date.getTime() - startParsed.date.getTime();
    if (diffMs > 0 && diffMs < 24 * 3600 * 1000) {
      const totalMinutes = Math.round(diffMs / 60000);
      const hrs = Math.floor(totalMinutes / 60);
      const mins = totalMinutes % 60;
      const durationStr = hrs > 0 ? `${hrs}h ${mins.toString().padStart(2, '0')}m` : `${mins}m`;
      actualWindowStr = `${formatClockTime(startParsed.hours, startParsed.minutes)} – ${formatClockTime(endParsed.hours, endParsed.minutes)} (${durationStr})`;
    }
  }

  return { descriptor, weighInTimeStr, scheduledTimeStr, actualWindowStr };
}

export function formatAttemptTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function parseIsoDatePart(raw: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!raw) return null;
  const match = String(raw).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDateRange(startDate: string, endDate: string | null): string {
  const start = parseIsoDatePart(startDate);
  if (!start) return startDate;
  const end = parseIsoDatePart(endDate);

  const startMonth = SHORT_MONTHS[start.month - 1];
  if (!end || (end.year === start.year && end.month === start.month && end.day === start.day)) {
    return `${startMonth} ${start.day}, ${start.year}`;
  }

  const endMonth = SHORT_MONTHS[end.month - 1];
  if (end.year === start.year && end.month === start.month) {
    return `${startMonth} ${start.day}–${end.day}, ${start.year}`;
  }
  if (end.year === start.year) {
    return `${startMonth} ${start.day} – ${endMonth} ${end.day}, ${start.year}`;
  }
  return `${startMonth} ${start.day}, ${start.year} – ${endMonth} ${end.day}, ${end.year}`;
}

function formatDateDelta(deltaDays: number | null): string | null {
  if (deltaDays === null || deltaDays === undefined || deltaDays === 0) return null;
  const absDays = Math.abs(deltaDays);
  const unit = absDays === 1 ? 'day' : 'days';
  return deltaDays > 0 ? `${absDays} ${unit} earlier` : `${absDays} ${unit} later`;
}

export function OwlcmsViewToggle({
  viewMode,
  onChange,
}: {
  viewMode: MeetEnrichmentViewMode;
  onChange: (mode: MeetEnrichmentViewMode) => void;
}) {
  const isEnriched = viewMode === 'enriched';
  return (
    <label className="flex items-center space-x-2.5 cursor-pointer mt-2 w-fit">
      <div className="relative">
        <input
          type="checkbox"
          className="sr-only"
          checked={isEnriched}
          onChange={(e) => onChange(e.target.checked ? 'enriched' : 'standard')}
        />
        <div
          className={`block w-9 h-5 rounded-full transition-colors ${
            isEnriched ? 'bg-accent-primary' : 'bg-app-surface border border-app-secondary'
          }`}
        />
        <div
          className={`absolute left-0.5 top-0.5 bg-white w-4 h-4 rounded-full transition-transform ${
            isEnriched ? 'transform translate-x-4' : ''
          }`}
        />
      </div>
      <span className="text-xs font-medium text-app-secondary select-none text-nowrap">
        Include owlcms Details
      </span>
    </label>
  );
}

export function LinkedOwlcmsMeetLinks({
  links,
}: {
  links: LinkedOwlcmsMeet[];
}) {
  const internalLinks = links.filter(
    (link) => link.relationship_type === 'full_1_to_1' || link.relationship_type === 'subset_overlap'
  );

  if (internalLinks.length === 0) return null;

  return (
    <div className="flex flex-col w-full lg:w-auto lg:shrink-0">
      <div className="flex flex-col gap-2 w-full lg:w-auto lg:items-end">
        <p className="text-xs font-semibold text-app-secondary border-b border-app-secondary pb-0.5 mb-1 self-stretch lg:text-right whitespace-nowrap">
          OWLanalytics Internal Links
        </p>
        <div className="flex flex-wrap gap-2 lg:flex-col lg:items-end">
          {internalLinks.map((link) => {
            const isPartial = link.relationship_type === 'subset_overlap';
            const deltaLabel = formatDateDelta(link.date_delta_days);
            const matchLabel = `${link.exact_snatch_cj_matches} matched ${link.exact_snatch_cj_matches === 1 ? 'result' : 'results'}`;
            const dateRange = formatDateRange(link.start_date, link.end_date);
            const tooltipParts = [
              link.meet_name,
              dateRange,
              isPartial ? `Subset of linked OWLCMS meet • ${matchLabel}` : matchLabel,
              deltaLabel ? `Start date ${deltaLabel}` : null,
            ].filter(Boolean);

            return (
              <Link
                key={link.owlcms_meet_id}
                href={`/meet/owlcms/${link.owlcms_meet_id}`}
                title={tooltipParts.join('\n')}
                className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary hover:border-app-primary rounded-md text-app-secondary hover:text-app-primary transition-colors text-sm whitespace-nowrap"
              >
                <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                <span>owlcms Meet</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function LinkedFederationMeetLinks({
  links,
}: {
  links: LinkedFederationMeet[];
}) {
  const internalLinks = links.filter(
    (link) => link.relationship_type === 'full_1_to_1' || link.relationship_type === 'subset_overlap'
  );

  if (internalLinks.length === 0) return null;

  return (
    <div className="flex flex-col w-full lg:w-auto lg:shrink-0">
      <div className="flex flex-col gap-2 w-full lg:w-auto lg:items-end">
        <p className="text-xs font-semibold text-app-secondary border-b border-app-secondary pb-0.5 mb-1 self-stretch lg:text-right whitespace-nowrap">
          OWLanalytics Internal Links
        </p>
        <div className="flex flex-wrap gap-2 lg:flex-col lg:items-end">
          {internalLinks.map((link) => {
            const isOwlcms = link.federation === 'owlcms';
            const isIwf = link.federation === 'iwf';
            const href = isOwlcms
              ? `/meet/owlcms/${link.meet_id}`
              : isIwf
              ? `/meet/iwf/${link.meet_id}`
              : `/meet/${link.meet_id}`;
            const label = isOwlcms ? 'owlcms Meet' : isIwf ? 'IWF Meet' : 'USAW Meet';
            const deltaLabel = formatDateDelta(link.date_delta_days);
            const matchLabel = `${link.exact_snatch_cj_matches} matched ${link.exact_snatch_cj_matches === 1 ? 'result' : 'results'}`;
            const dateLabel = link.start_date ? formatDateRange(link.start_date, null) : null;
            const hopLabel =
              typeof link.hop_distance === 'number' && link.hop_distance >= 2
                ? `Transitive link (${link.hop_distance} hops)`
                : null;
            const tooltipParts = [
              link.meet_name || label,
              dateLabel,
              link.relationship_type === 'subset_overlap'
                ? `Subset overlap • ${matchLabel}`
                : matchLabel,
              hopLabel,
              deltaLabel ? `Start date ${deltaLabel}` : null,
            ].filter(Boolean);

            return (
              <Link
                key={`${link.federation}-${link.meet_id}`}
                href={href}
                title={tooltipParts.join('\n')}
                className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary hover:border-app-primary rounded-md text-app-secondary hover:text-app-primary transition-colors text-sm whitespace-nowrap"
              >
                {isOwlcms ? (
                  <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                ) : isIwf ? (
                  <Globe className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Trophy className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function OwlcmsSingleAthleteBadge({
  enrichment,
}: {
  enrichment: OwlcmsResultEnrichment;
}) {
  return (
    <Link
      href={`/meet/owlcms/${enrichment.owlcms_meet_id}`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-accent-primary/10 text-accent-primary border border-accent-primary/25 hover:bg-accent-primary/20 transition-colors shrink-0"
      title="View this athlete's platform timing and session record in the linked OWLCMS meet"
    >
      <Link2 className="h-2.5 w-2.5" />
      <span>OWLCMS</span>
    </Link>
  );
}

export function OwlcmsInlineMetadata({
  enrichment,
  sessionMeta,
}: {
  enrichment: OwlcmsResultEnrichment;
  sessionMeta?: OwlcmsSessionMetadata | null;
}) {
  const parts: React.ReactNode[] = [];
  const { descriptor } = formatOwlcmsSessionDisplay(enrichment.session_name, sessionMeta);

  if (descriptor) {
    parts.push(
      <span
        key="session"
        className="font-medium text-app-secondary"
        title={`Platform Competition Session: ${descriptor}`}
      >
        {descriptor}
      </span>
    );
  }
  if (enrichment.lot_number !== null && enrichment.lot_number !== undefined) {
    parts.push(
      <span
        key="lot"
        className="underline decoration-dotted decoration-app-muted cursor-help"
        title="Random number drawn at weigh-in. When two athletes attempt the same barbell weight on the same attempt, the athlete with the lower lot number must lift first."
      >
        Lot {enrichment.lot_number}
      </span>
    );
  }
  if (enrichment.start_number !== null && enrichment.start_number !== undefined) {
    parts.push(
      <span
        key="start"
        className="underline decoration-dotted decoration-app-muted cursor-help"
        title="Official start number assigned after weigh-in matching the competition bib."
      >
        Start #{enrichment.start_number}
      </span>
    );
  }

  if (parts.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-app-muted mt-0.5">
      {parts.map((part, idx) => (
        <React.Fragment key={idx}>
          {idx > 0 && <span>•</span>}
          {part}
        </React.Fragment>
      ))}
    </div>
  );
}

function toFiniteNumber(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function renderAttemptTimeline(
  attemptNum: 1 | 2 | 3,
  rawWeight: string | number | null | undefined,
  declaration: number | null,
  change1: number | null,
  change2: number | null,
  liftTime: string | null | undefined
) {
  const numericWeight = toFiniteNumber(rawWeight);
  const hasWeight = numericWeight !== null && numericWeight !== 0;

  if (!hasWeight) {
    return (
      <div className="py-2 px-3 rounded border border-app-primary/15 bg-app-card/30 flex items-center justify-between text-xs">
        <span className="font-bold text-app-secondary">Attempt {attemptNum}</span>
        <span className="text-app-muted italic text-[11px]">Did not attempt</span>
      </div>
    );
  }

  const isGood = numericWeight > 0;
  const absWeight = Math.abs(numericWeight);
  const formattedTime = formatAttemptTime(liftTime);
  const isChange1Unchanged = change1 !== null && declaration !== null && change1 === declaration;
  const isChange2Unchanged = change2 !== null && change1 !== null && change2 === change1;
  const unchangedTooltip = 'Official competition record reflects no alteration from the declared weight.';

  return (
    <div className="p-3 rounded-lg border border-app-primary/25 bg-app-card/40 space-y-2 text-xs">
      {/* Top Line: Attempt Number & Timestamp */}
      <div className="flex items-center gap-2">
        <span className="font-bold text-app-primary text-sm">Attempt {attemptNum}</span>
        {formattedTime && (
          <span className="text-[11px] text-app-muted" title={`Official attempt timestamp: ${liftTime}`}>
            • {formattedTime}
          </span>
        )}
      </div>

      {/* Cascading Progression Tree */}
      <div className="space-y-1.5 pt-1 text-[11px]">
        {/* Level 1: Initial Declaration */}
        <div>
          <div className="inline-flex items-center gap-2 py-1 px-2.5 rounded bg-app-surface/60 border border-app-primary/20 whitespace-nowrap">
            <span className="text-app-muted font-medium">Declaration:</span>
            <span className="font-semibold text-app-primary">{declaration ?? absWeight}kg</span>
          </div>
        </div>

        {/* Level 2: Change 1 (Indented under Declaration) */}
        {change1 !== null && (
          <div className="ml-4 pl-2.5 border-l-2 border-accent-primary/40">
            <div className="inline-flex items-center gap-2 py-1 px-2.5 rounded bg-app-surface/60 border border-app-primary/20 whitespace-nowrap">
              <span className="text-app-muted font-medium">Change 1:</span>
              <span
                className={`font-semibold text-app-primary ${
                  isChange1Unchanged ? 'underline decoration-dotted decoration-app-muted cursor-help' : ''
                }`}
                title={isChange1Unchanged ? unchangedTooltip : 'First official weight change'}
              >
                {change1}kg
              </span>
            </div>
          </div>
        )}

        {/* Level 3: Change 2 (Indented under Change 1) */}
        {change2 !== null && (
          <div className="ml-8 pl-2.5 border-l-2 border-accent-primary/40">
            <div className="inline-flex items-center gap-2 py-1 px-2.5 rounded bg-app-surface/60 border border-app-primary/20 whitespace-nowrap">
              <span className="text-app-muted font-medium">Change 2:</span>
              <span
                className={`font-semibold text-app-primary ${
                  isChange2Unchanged ? 'underline decoration-dotted decoration-app-muted cursor-help' : ''
                }`}
                title={isChange2Unchanged ? unchangedTooltip : 'Second official weight change'}
              >
                {change2}kg
              </span>
            </div>
          </div>
        )}

        {/* Level 4: Loaded Barbell */}
        <div className={`${change2 !== null ? 'ml-12' : change1 !== null ? 'ml-8' : 'ml-4'} pl-2.5 border-l-2 border-app-primary/30`}>
          <div className="inline-flex items-center gap-2 py-1 px-2.5 rounded bg-app-surface/80 border border-app-primary/30 text-app-primary whitespace-nowrap">
            <span className="font-medium text-app-muted">Loaded:</span>
            <span className="font-bold text-app-primary">{absWeight}kg</span>
          </div>
        </div>

        {/* Level 5: Attempt Result */}
        <div
          className={`${change2 !== null ? 'ml-16' : change1 !== null ? 'ml-12' : 'ml-8'} pl-2.5 border-l-2 ${
            isGood ? 'border-emerald-500/50' : 'border-red-500/50'
          }`}
        >
          <span
            className={`inline-flex items-center font-semibold px-2 py-0.5 rounded text-[11px] border shrink-0 ${
              isGood
                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                : 'bg-red-500/15 text-red-400 border-red-500/30'
            }`}
          >
            {absWeight}kg {isGood ? 'Good Lift' : 'No Lift'}
          </span>
        </div>
      </div>
    </div>
  );
}

export function OwlcmsEnrichmentDrawer({
  athleteName,
  bodyWeightKg,
  bestSnatch,
  bestCj,
  snatchAttempts,
  cjAttempts,
  enrichment,
  sessionMeta,
}: {
  athleteName: string;
  bodyWeightKg: string | number | null | undefined;
  bestSnatch?: string | number | null | undefined;
  bestCj?: string | number | null | undefined;
  snatchAttempts: [string | number | null | undefined, string | number | null | undefined, string | number | null | undefined];
  cjAttempts: [string | number | null | undefined, string | number | null | undefined, string | number | null | undefined];
  enrichment: OwlcmsResultEnrichment;
  sessionMeta?: OwlcmsSessionMetadata | null;
}) {
  const prog = enrichment.attempt_progression ?? {};
  const entryTotal = toFiniteNumber(enrichment.entry_total);
  const officialBodyWeight = enrichment.body_weight_kg ?? bodyWeightKg;
  const sessionDisplay = formatOwlcmsSessionDisplay(enrichment.session_name, sessionMeta);

  return (
    <div className="space-y-4 max-w-5xl">
      {/* Header metadata row */}
      <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-app-secondary border-b border-app-primary/40 pb-2">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <strong className="font-bold text-app-primary">{athleteName}</strong>{' '}
            <span className="font-normal text-app-secondary">Attempt Progression &amp; Scorecard Details</span>
          </div>
          <span>•</span>
          <span
            className="underline decoration-dotted decoration-app-muted cursor-help"
            title="Random number drawn at weigh-in. When two athletes attempt the same barbell weight on the same attempt, the athlete with the lower lot number must lift first."
          >
            Lot #{enrichment.lot_number ?? '-'}
          </span>
          {enrichment.start_number !== null && enrichment.start_number !== undefined && (
            <>
              <span>•</span>
              <span
                className="underline decoration-dotted decoration-app-muted cursor-help"
                title="Official start number assigned after weigh-in matching the competition bib. In multi-category sessions, allocated category by category from lowest to highest, in numerical sequence of lot numbers."
              >
                Start #{enrichment.start_number}
              </span>
            </>
          )}
          {sessionDisplay.descriptor && (
            <>
              <span>•</span>
              <span title="Official competition platform and session assignment">
                Session: {sessionDisplay.descriptor}
                {sessionDisplay.weighInTimeStr && <> • Weigh-in: {sessionDisplay.weighInTimeStr}</>}
                {sessionDisplay.scheduledTimeStr && (
                  <> • Session Start Scheduled: {sessionDisplay.scheduledTimeStr}</>
                )}
                {sessionDisplay.actualWindowStr && (
                  <> • Actual Session Time: {sessionDisplay.actualWindowStr}</>
                )}
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {officialBodyWeight !== null &&
            officialBodyWeight !== undefined &&
            String(officialBodyWeight).trim() !== '' && (
            <span title="Official bodyweight recorded at technical weigh-in">
              Official Bodyweight: <strong className="text-app-primary">{officialBodyWeight}kg</strong>
            </span>
          )}
          {enrichment.scale_weight_kg !== null && enrichment.scale_weight_kg !== undefined && (
            <span title="Exact scale weight reading before rounding">
              Scale Reading: <strong className="text-app-primary">{enrichment.scale_weight_kg}kg</strong>
            </span>
          )}
          {entryTotal !== null && (
            <span title="Declared entry total or qualifying total">
              Entry Total: <strong className="text-app-primary">{entryTotal}kg</strong>
            </span>
          )}
        </div>
      </div>

      {/* Attempt Progression Sheet (Side-by-Side Cards) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        {/* Snatch attempts */}
        <div className="p-3.5 rounded-lg border border-app-primary bg-app-surface space-y-3">
          <div
            className="font-bold text-app-primary flex items-center justify-between pb-1.5 border-b border-app-primary/30"
            style={{ color: 'var(--chart-snatch)' }}
          >
            <span className="text-sm font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--chart-snatch)' }} />
              Snatch Attempts
            </span>
            <span className="text-xs font-semibold">
              Best: {bestSnatch !== null && bestSnatch !== undefined && String(bestSnatch).trim() !== '' ? `${bestSnatch}kg` : '-'}
            </span>
          </div>
          <div className="space-y-2">
            {renderAttemptTimeline(
              1,
              snatchAttempts[0],
              toFiniteNumber(prog.snatch1Declaration),
              toFiniteNumber(prog.snatch1Change1),
              toFiniteNumber(prog.snatch1Change2),
              enrichment.snatch_1_time ?? (typeof prog.snatch1LiftTime === 'string' ? prog.snatch1LiftTime : null)
            )}
            {renderAttemptTimeline(
              2,
              snatchAttempts[1],
              toFiniteNumber(prog.snatch2Declaration),
              toFiniteNumber(prog.snatch2Change1),
              toFiniteNumber(prog.snatch2Change2),
              enrichment.snatch_2_time ?? (typeof prog.snatch2LiftTime === 'string' ? prog.snatch2LiftTime : null)
            )}
            {renderAttemptTimeline(
              3,
              snatchAttempts[2],
              toFiniteNumber(prog.snatch3Declaration),
              toFiniteNumber(prog.snatch3Change1),
              toFiniteNumber(prog.snatch3Change2),
              enrichment.snatch_3_time ?? (typeof prog.snatch3LiftTime === 'string' ? prog.snatch3LiftTime : null)
            )}
          </div>
        </div>

        {/* Clean & Jerk attempts */}
        <div className="p-3.5 rounded-lg border border-app-primary bg-app-surface space-y-3">
          <div
            className="font-bold text-app-primary flex items-center justify-between pb-1.5 border-b border-app-primary/30"
            style={{ color: 'var(--chart-cleanjerk)' }}
          >
            <span className="text-sm font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--chart-cleanjerk)' }} />
              Clean &amp; Jerk Attempts
            </span>
            <span className="text-xs font-semibold">
              Best: {bestCj !== null && bestCj !== undefined && String(bestCj).trim() !== '' ? `${bestCj}kg` : '-'}
            </span>
          </div>
          <div className="space-y-2">
            {renderAttemptTimeline(
              1,
              cjAttempts[0],
              toFiniteNumber(prog.cleanJerk1Declaration),
              toFiniteNumber(prog.cleanJerk1Change1),
              toFiniteNumber(prog.cleanJerk1Change2),
              enrichment.cj_1_time ?? (typeof prog.cleanJerk1LiftTime === 'string' ? prog.cleanJerk1LiftTime : null)
            )}
            {renderAttemptTimeline(
              2,
              cjAttempts[1],
              toFiniteNumber(prog.cleanJerk2Declaration),
              toFiniteNumber(prog.cleanJerk2Change1),
              toFiniteNumber(prog.cleanJerk2Change2),
              enrichment.cj_2_time ?? (typeof prog.cleanJerk2LiftTime === 'string' ? prog.cleanJerk2LiftTime : null)
            )}
            {renderAttemptTimeline(
              3,
              cjAttempts[2],
              toFiniteNumber(prog.cleanJerk3Declaration),
              toFiniteNumber(prog.cleanJerk3Change1),
              toFiniteNumber(prog.cleanJerk3Change2),
              enrichment.cj_3_time ?? (typeof prog.cleanJerk3LiftTime === 'string' ? prog.cleanJerk3LiftTime : null)
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
