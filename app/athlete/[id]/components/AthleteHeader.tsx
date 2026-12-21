"use client";

import React from 'react';
import Link from 'next/link';
import {
  User,
  Dumbbell,
  ExternalLink,
  Globe,
  History,
  Pencil,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { CANONICAL_COUNTRY_NAMES } from '@/types/federation';
import { FlaggableTarget } from '@/app/components/reporting/FlaggableTarget';
import { useAuth } from '@/app/components/AuthProvider';
import { ROLES } from '@/lib/roles';
import { AthleteNameOverridesModal } from '@/app/components/admin/AthleteNameOverridesModal';
import { pollAdminScriptRun } from '@/lib/admin/pollAdminScriptRun';

interface AthleteExternalLink {
  type?: string;
  url?: string;
  id?: string | number | null;
  lifter_id?: string | number | null;
  membership_number?: string | number | null;
  internal_id?: string | number | null;
  iwf_lifter_id?: string | number | null;
}

interface HistoricalNameEntry {
  name?: string | null;
  source?: 'usaw' | 'iwf' | 'owlcms' | string | null;
  kind?: 'former' | 'federation_name' | string | null;
  start_year?: number | string | null;
  end_year?: number | string | null;
  first_seen?: string | null;
  last_seen?: string | null;
  meet_count?: number | null;
  updated_year?: number | string | null;
  manual?: boolean;
}

interface FederationMembership {
  federation_id?: string | null;
  federation_name?: string | null;
  federation_code?: string | null;
  membership_number?: string | number | null;
  status?: string | null;
}

function formatFederationMembership(m: FederationMembership): string | null {
  const num =
    m?.membership_number !== null && m?.membership_number !== undefined
      ? String(m.membership_number).trim()
      : '';
  if (!num) return null;
  const name = m?.federation_name?.trim() || '';
  const code = m?.federation_code?.trim() || '';
  if (name && code && !name.toUpperCase().includes(`(${code.toUpperCase()})`)) {
    return `${name} (${code}) Membership #${num}`;
  }
  if (name) return `${name} Membership #${num}`;
  if (code) return `${code} Membership #${num}`;
  return `Membership #${num}`;
}

function isValidDisplayValue(val?: string | number | null): boolean {
  if (val === null || val === undefined) return false;
  const trimmed = String(val).trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return lower !== '-' && lower !== '—' && lower !== 'n/a' && lower !== 'none' && lower !== 'null';
}

function normalizeNameKey(name?: string | null): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function formatYearSpan(
  startRaw?: number | string | null,
  endRaw?: number | string | null,
  fallbackRaw?: number | string | null
): string {
  const toYear = (val?: number | string | null): number | null => {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isInteger(n) && n > 1900 && n <= 2100 ? n : null;
  };
  const start = toYear(startRaw);
  const end = toYear(endRaw);
  if (start !== null && end !== null) {
    const minYear = Math.min(start, end);
    const maxYear = Math.max(start, end);
    return minYear !== maxYear ? ` (${minYear}–${maxYear})` : ` (${minYear})`;
  }
  if (start !== null) return ` (${start})`;
  if (end !== null) return ` (${end})`;
  const fallback = toYear(fallbackRaw);
  return fallback !== null ? ` (${fallback})` : '';
}

function getSport80InternalId(link: AthleteExternalLink): string | null {
  if (link.internal_id !== null && link.internal_id !== undefined) {
    const internalId = String(link.internal_id).trim();
    if (internalId) return internalId;
  }
  if (!link.url) return null;
  try {
    const pathname = new URL(link.url).pathname;
    const match = pathname.match(/\/member\/([^/]+)\/?$/i);
    return match?.[1] ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

interface AthleteHeaderProps {
  athlete: any;
  recentInfo: { wso: string | null; club: string | null };
  results?: any[];
  iwfProfiles: { id: string; url: string | null }[];
  iwfResults: any[];
  showIwfResults: boolean;
  setShowIwfResults: (show: boolean) => void;
  forceIwfMode?: boolean;
  forceOwlcmsMode?: boolean;
  currentIwfId?: string;
  currentOwlcmsId?: string;
  linkedOwlcmsId?: number | null;
  owlcmsResults?: any[];
  showOwlcmsResults?: boolean;
  setShowOwlcmsResults?: (show: boolean) => void;
  showUsawResults?: boolean;
  setShowUsawResults?: (show: boolean) => void;
  pageDataSource?: string;
  pageEntityId?: string;
}

export function AthleteHeader({
  athlete,
  recentInfo,
  results = [],
  iwfProfiles,
  iwfResults,
  showIwfResults,
  setShowIwfResults,
  forceIwfMode = false,
  forceOwlcmsMode = false,
  currentIwfId,
  currentOwlcmsId,
  linkedOwlcmsId,
  owlcmsResults,
  showOwlcmsResults = false,
  setShowOwlcmsResults,
  showUsawResults = false,
  setShowUsawResults,
  pageDataSource = 'usaw',
  pageEntityId = '',
}: AthleteHeaderProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === ROLES.ADMIN;
  const canInlineEditName =
    isAdmin &&
    (pageDataSource === 'usaw' || pageDataSource === 'iwf' || pageDataSource === 'owlcms') &&
    Boolean(pageEntityId);

  const [editNameOpen, setEditNameOpen] = React.useState(false);
  const [shardRebuildState, setShardRebuildState] = React.useState<
    'idle' | 'queuing' | 'queued' | 'running' | 'succeeded' | 'failed'
  >('idle');
  const [shardRebuildMessage, setShardRebuildMessage] = React.useState<string | null>(null);
  const shardRebuildAbortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    return () => {
      shardRebuildAbortRef.current?.abort();
    };
  }, []);

  const handleRebuildShard = React.useCallback(async () => {
    if (
      !canInlineEditName ||
      shardRebuildState === 'queuing' ||
      shardRebuildState === 'queued' ||
      shardRebuildState === 'running'
    ) {
      return;
    }

    shardRebuildAbortRef.current?.abort();
    const controller = new AbortController();
    shardRebuildAbortRef.current = controller;

    setShardRebuildState('queuing');
    setShardRebuildMessage(null);

    try {
      const res = await fetch('/api/admin/rebuild-athlete-shards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: pageDataSource,
          entityId: pageEntityId,
          dryRun: false,
        }),
        signal: controller.signal,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.runId) {
        setShardRebuildState('failed');
        setShardRebuildMessage(data.error || `Failed to queue rebuild (HTTP ${res.status}).`);
        return;
      }

      setShardRebuildState('queued');
      setShardRebuildMessage(`Run #${data.runId} queued`);

      const finalRun = await pollAdminScriptRun({
        endpoint: '/api/admin/rebuild-athlete-shards',
        runId: Number(data.runId),
        initialRun: data.run || null,
        intervalMs: 2000,
        signal: controller.signal,
        onUpdate: (run) => {
          if (run.status === 'RUNNING') {
            setShardRebuildState('running');
            setShardRebuildMessage(`Rebuilding shard (Run #${run.id})...`);
          } else if (run.status === 'QUEUED') {
            setShardRebuildState('queued');
            setShardRebuildMessage(`Run #${run.id} queued...`);
          }
        },
      });

      if (finalRun.status === 'SUCCESS') {
        setShardRebuildState('succeeded');
        setShardRebuildMessage(`Shard rebuilt (Run #${finalRun.id})`);
      } else {
        setShardRebuildState('failed');
        setShardRebuildMessage(
          finalRun.error_message || `Shard rebuild ${finalRun.status.toLowerCase()} (Run #${finalRun.id}).`
        );
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setShardRebuildState('failed');
      setShardRebuildMessage(err?.message || 'Failed to rebuild athlete shard.');
    }
  }, [canInlineEditName, pageDataSource, pageEntityId, shardRebuildState]);

  const knownHistoricalNames = React.useMemo(() => {
    const list: string[] = [];
    if (Array.isArray(athlete?.historical_names)) {
      for (const h of athlete.historical_names) {
        if (typeof h?.name === 'string' && h.name.trim()) {
          list.push(h.name.trim());
        }
      }
    }
    if (Array.isArray(athlete?.former_names)) {
      for (const f of athlete.former_names) {
        if (typeof f?.name === 'string' && f.name.trim()) {
          list.push(f.name.trim());
        }
      }
    }
    return list;
  }, [athlete?.historical_names, athlete?.former_names]);

  const representedCountries = React.useMemo(() => {
    const codes = new Set<string>();
    if (athlete?.nation_code) codes.add(athlete.nation_code.toUpperCase());
    (owlcmsResults || []).forEach((r: any) => {
      const c = r.country || r.country_code || r.nation_code;
      if (c && typeof c === 'string' && c.length <= 4) codes.add(c.toUpperCase());
    });
    if (Boolean(forceIwfMode) || Boolean(showIwfResults)) {
      (iwfResults || []).forEach((r: any) => {
        const c = r.country || r.country_code || r.nation;
        if (c && typeof c === 'string' && c.length <= 4) codes.add(c.toUpperCase());
      });
    }
    return Array.from(codes).map(code => {
      const name = CANONICAL_COUNTRY_NAMES[code];
      return name ? `${name} (${code})` : code;
    });
  }, [athlete, owlcmsResults, iwfResults, forceIwfMode, showIwfResults]);

  const { birthYear, currentCompetitionAge } = React.useMemo(() => {
    const extractYear = (dateVal: unknown): number | null => {
      if (!dateVal) return null;
      const str = String(dateVal);
      const match = str.match(/^(\d{4})/);
      if (match) {
        const y = Number(match[1]);
        return Number.isFinite(y) ? y : null;
      }
      const parsed = new Date(str);
      return Number.isNaN(parsed.getTime()) ? null : parsed.getUTCFullYear();
    };

    const parseYear = (val: unknown): number | null => {
      const n = Number(val);
      return Number.isInteger(n) && n > 1900 && n <= 2100 ? n : null;
    };

    let resolvedBirthYear = parseYear(athlete?.birth_year ?? athlete?.birthYear);

    if (!resolvedBirthYear) {
      for (const r of results) {
        const y = parseYear(r?.birth_year);
        if (y) {
          resolvedBirthYear = y;
          break;
        }
      }
    }

    if (!resolvedBirthYear) {
      for (const r of results) {
        const age = Number(r?.competition_age);
        const meetYear = extractYear(r?.date);
        if (Number.isInteger(age) && age > 0 && age < 120 && meetYear) {
          resolvedBirthYear = meetYear - age;
          break;
        }
      }
    }

    const currentYear = new Date().getFullYear();
    const hasRecentCompetition = results.some((r) => {
      const meetYear = extractYear(r?.date);
      return meetYear !== null && meetYear >= currentYear - 2 && meetYear <= currentYear;
    });

    const computedAge =
      resolvedBirthYear && hasRecentCompetition ? currentYear - resolvedBirthYear : null;

    return {
      birthYear: resolvedBirthYear,
      currentCompetitionAge: computedAge,
    };
  }, [athlete, results]);

  const externalLinks: AthleteExternalLink[] = Array.isArray(
    athlete?.external_links
  )
    ? athlete.external_links
    : [];
  const validExternalLinks = externalLinks.filter((link) => Boolean(link.url));
  const externalUsawLinks = validExternalLinks.filter(
    (link) => link.type === 'usaw'
  );
  const externalIwfLinks = validExternalLinks.filter(
    (link) => link.type === 'iwf'
  );
  const usawMembershipCounts = new Map<string, number>();
  for (const link of externalUsawLinks) {
    if (link.membership_number !== null && link.membership_number !== undefined) {
      const key = String(link.membership_number).trim();
      if (key) {
        usawMembershipCounts.set(key, (usawMembershipCounts.get(key) ?? 0) + 1);
      }
    }
  }
  const iwfIdCounts = new Map<string, number>();
  for (const link of externalIwfLinks) {
    if (link.iwf_lifter_id !== null && link.iwf_lifter_id !== undefined) {
      const key = String(link.iwf_lifter_id).trim();
      if (key) {
        iwfIdCounts.set(key, (iwfIdCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const { sameFederationFormerNames, crossFederationNameGroups, hasToggleGatedAliases } = React.useMemo(() => {
    const rawEntries: HistoricalNameEntry[] =
      Array.isArray(athlete?.historical_names) && athlete.historical_names.length > 0
        ? athlete.historical_names
        : Array.isArray(athlete?.former_names) && athlete.former_names.length > 0
          ? athlete.former_names.map((fn: HistoricalNameEntry) => ({
              ...fn,
              source: fn.source || 'usaw',
              kind: fn.kind || 'former',
            }))
          : [];

    const displayNameKey = normalizeNameKey(athlete?.displayName);
    const suppressedNameKeys = new Set<string>(
      Array.isArray(athlete?.name_overrides?.suppressed_names)
        ? athlete.name_overrides.suppressed_names
            .map((s: unknown) => (typeof s === 'string' ? normalizeNameKey(s) : ''))
            .filter(Boolean)
        : []
    );
    const activeSource = (pageDataSource || 'usaw').toLowerCase();
    const isUsawVisible = (!forceIwfMode && !forceOwlcmsMode) || Boolean(showUsawResults);
    const isIwfVisible = Boolean(forceIwfMode) || Boolean(showIwfResults);
    const isOwlcmsVisible = Boolean(forceOwlcmsMode) || Boolean(showOwlcmsResults);

    const isSourceVisible = (src: string) => {
      if (src === 'usaw') return isUsawVisible;
      if (src === 'iwf') return isIwfVisible;
      if (src === 'owlcms') return isOwlcmsVisible;
      return true;
    };

    let hasGated = false;
    const former: HistoricalNameEntry[] = [];
    const crossBySource = new Map<string, HistoricalNameEntry[]>();
    const seenKeys = new Set<string>();

    for (const entry of rawEntries) {
      const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
      if (!name) continue;
      const nameKey = normalizeNameKey(name);
      if (!nameKey || nameKey === displayNameKey || suppressedNameKeys.has(nameKey)) continue;

      const src =
        typeof entry.source === 'string' && entry.source.trim()
          ? entry.source.trim().toLowerCase()
          : activeSource;
      if (!entry.manual) {
        if (src !== activeSource && (src === 'usaw' || src === 'iwf' || src === 'owlcms')) {
          hasGated = true;
        }
        if (!isSourceVisible(src)) continue;
      }

      const dedupeKey = `${src}:${nameKey}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const isCrossFederation = src !== activeSource || entry.kind === 'federation_name';
      if (isCrossFederation) {
        const bucket = crossBySource.get(src) || [];
        bucket.push({ ...entry, name, source: src });
        crossBySource.set(src, bucket);
      } else {
        former.push({ ...entry, name, source: src });
      }
    }

    const federationVisibleNameKeys = new Set<string>();
    for (const entry of former) {
      federationVisibleNameKeys.add(normalizeNameKey(entry.name));
    }
    for (const [src, entries] of crossBySource.entries()) {
      if (src === 'owlcms') continue;
      for (const entry of entries) {
        federationVisibleNameKeys.add(normalizeNameKey(entry.name));
      }
    }

    const sourcePrefixes: Record<string, string> = {
      iwf: 'Competed in IWF as',
      usaw: 'Competed in USAW as',
      owlcms: 'Also competed as',
    };
    const crossGroups = Array.from(crossBySource.entries())
      .map(([src, entries]) => ({
        source: src,
        prefix: sourcePrefixes[src] || `Competed in ${src.toUpperCase()} as`,
        entries:
          src === 'owlcms'
            ? entries.filter(
                (entry) => !federationVisibleNameKeys.has(normalizeNameKey(entry.name))
              )
            : entries,
      }))
      .filter((group) => group.entries.length > 0);

    return {
      sameFederationFormerNames: former,
      crossFederationNameGroups: crossGroups,
      hasToggleGatedAliases: hasGated,
    };
  }, [
    athlete?.historical_names,
    athlete?.former_names,
    athlete?.displayName,
    athlete?.name_overrides?.suppressed_names,
    pageDataSource,
    forceIwfMode,
    forceOwlcmsMode,
    showUsawResults,
    showIwfResults,
    showOwlcmsResults,
  ]);

  if (!athlete) return null;

  const owlcmsMembershipLabels = (Array.isArray(athlete.memberships) ? athlete.memberships : [])
    .map(formatFederationMembership)
    .filter((label: string | null): label is string => Boolean(label));

  const renderLegacyUsawLink = (
    internalId: string | number,
    label: string,
    key: string
  ) => {
    const link = (
      <a
        href={`https://usaweightlifting.sport80.com/public/rankings/member/${internalId}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center space-x-2 px-3 py-1.5 lg:px-0 lg:py-0 border border-app-secondary lg:border-0 rounded-md lg:rounded-none hover:bg-app-tertiary lg:hover:bg-transparent text-app-secondary lg:text-app-tertiary hover:text-app-primary lg:hover:text-accent-primary transition-colors text-sm max-w-full"
      >
        <ExternalLink className="h-3.5 w-3.5 lg:h-4 lg:w-4 shrink-0" />
        <span className="truncate">{label}</span>
      </a>
    );
    if (pageDataSource !== 'usaw' || !athlete.lifter_id) {
      return React.cloneElement(link, { key });
    }
    return (
      <FlaggableTarget
        key={key}
        inline
        target={{
          key: `external_profile_link:usaw:${internalId}`,
          target_data_source: 'usaw',
          target_entity_type: 'external_profile_link',
          target_entity_id: String(internalId),
          label: `${label}: ${athlete.displayName}`,
          sub_label:
            'Specific USAW official profile connected to this athlete page',
          target_snapshot: {
            lifter_id: athlete.lifter_id,
            membership_number: athlete.membership_number ?? null,
            internal_id: String(internalId),
            url: `https://usaweightlifting.sport80.com/public/rankings/member/${internalId}`,
            athlete_name: athlete.displayName,
          },
          issue_category: 'combined_same_name_athletes',
          related_entities: [],
        }}
      >
        {link}
      </FlaggableTarget>
    );
  };

  const hasUsawInternalLink =
    (forceIwfMode || forceOwlcmsMode) && Boolean(athlete.linked_usaw_id || athlete.membership_number);
  const hasIwfInternalLink = !forceIwfMode && Boolean(athlete.linked_iwf_id);
  const legacyIwfProfileLinks =
    !forceIwfMode && !forceOwlcmsMode && !athlete.linked_iwf_id
      ? iwfProfiles.filter((p) => {
          const cleanCurrentId = currentIwfId?.replace('iwf-', '');
          const cleanProfileId = String(p.id).replace('iwf-', '');
          return !cleanCurrentId || cleanProfileId !== cleanCurrentId;
        })
      : [];
  const hasFallbackIwfInternalLink =
    !forceIwfMode &&
    !forceOwlcmsMode &&
    !athlete.linked_iwf_id &&
    iwfProfiles.length === 0 &&
    iwfResults.length > 0 &&
    Boolean(iwfResults[0].iwf_lifter_id);
  const hasOwlcmsInternalLink = !forceOwlcmsMode && Boolean(linkedOwlcmsId);
  const hasInternalLinks =
    hasUsawInternalLink ||
    hasIwfInternalLink ||
    legacyIwfProfileLinks.length > 0 ||
    hasFallbackIwfInternalLink ||
    hasOwlcmsInternalLink;

  const hasUsawToggle =
    (forceIwfMode || forceOwlcmsMode) &&
    Boolean(
      athlete.linked_usaw_id ||
        athlete.membership_number ||
        (athlete.usaw_results && athlete.usaw_results.length > 0)
    ) &&
    Boolean(setShowUsawResults);
  const hasIwfToggle =
    !forceIwfMode &&
    Boolean(
      athlete.linked_iwf_id ||
        (athlete.iwf_results && athlete.iwf_results.length > 0) ||
        iwfResults.length > 0
    ) &&
    Boolean(setShowIwfResults);
  const hasOwlcmsToggle =
    !forceOwlcmsMode &&
    Boolean(owlcmsResults && owlcmsResults.length > 0) &&
    Boolean(setShowOwlcmsResults);
  const hasAnyToggle = hasUsawToggle || hasIwfToggle || hasOwlcmsToggle;

  const hasExternalLinks =
    validExternalLinks.length > 0 ||
    Boolean(athlete.internal_id) ||
    Boolean(athlete.internal_id_2) ||
    Boolean(athlete.linked_iwf_id) ||
    (!athlete.linked_iwf_id && iwfProfiles.some((p) => Boolean(p.url)));

  const showAliasSlot =
    sameFederationFormerNames.length > 0 ||
    crossFederationNameGroups.length > 0 ||
    hasToggleGatedAliases;

  const demographicItems: Array<{ label: string; value: string; fullWidth?: boolean }> = [];
  if (forceOwlcmsMode) {
    owlcmsMembershipLabels.forEach((label: string) => {
      const idx = label.lastIndexOf(' Membership #');
      if (idx !== -1) {
        demographicItems.push({
          label: `${label.slice(0, idx)} Membership`,
          value: `#${label.slice(idx + ' Membership #'.length)}`,
          fullWidth: label.length > 34,
        });
      } else {
        demographicItems.push({ label: 'Membership', value: label, fullWidth: label.length > 24 });
      }
    });
  } else if (forceIwfMode) {
    const cleanIwfId = currentIwfId?.replace('iwf-', '');
    if (isValidDisplayValue(cleanIwfId)) {
      demographicItems.push({ label: 'IWF Athlete ID', value: String(cleanIwfId) });
    }
  } else if (isValidDisplayValue(athlete.membership_number)) {
    demographicItems.push({ label: 'USAW Membership', value: `#${athlete.membership_number}` });
  }

  if (athlete.gender) {
    demographicItems.push({
      label: 'Gender',
      value: athlete.gender === 'M' ? 'Male' : athlete.gender === 'F' ? 'Female' : String(athlete.gender),
    });
  }
  if (birthYear) {
    demographicItems.push({ label: 'Birth Year', value: String(birthYear) });
  }
  if (currentCompetitionAge !== null) {
    demographicItems.push({ label: 'Comp. Age', value: String(currentCompetitionAge) });
  }

  if (forceOwlcmsMode) {
    if (isValidDisplayValue(athlete.club_name)) {
      demographicItems.push({ label: 'Club', value: String(athlete.club_name).trim() });
    }
    if (representedCountries.length > 0) {
      demographicItems.push({
        label: representedCountries.length > 1 ? 'Countries' : 'Country',
        value: representedCountries.join(' • '),
        fullWidth: representedCountries.join(' • ').length > 26,
      });
    }
  } else if (forceIwfMode) {
    if (isValidDisplayValue(athlete.nation)) {
      demographicItems.push({ label: 'Country', value: String(athlete.nation).trim() });
    } else if (isValidDisplayValue(athlete.nation_code)) {
      demographicItems.push({ label: 'Country Code', value: String(athlete.nation_code).trim() });
    }
  } else {
    if (isValidDisplayValue(recentInfo.wso)) {
      demographicItems.push({ label: 'WSO', value: String(recentInfo.wso).trim() });
    }
    if (isValidDisplayValue(recentInfo.club)) {
      demographicItems.push({ label: 'Barbell Club', value: String(recentInfo.club).trim() });
    }
  }

  demographicItems.push({ label: 'Participations', value: String(results.length) });

  return (
    <div className="card-primary mb-8">
      <div className="flex flex-col lg:flex-row lg:items-start gap-6 lg:gap-8 w-full">
        {/* Left Group: Column 1 (Identity & Toggles) + Column 2 (Demographics) kept proximate */}
        <div className="flex flex-col md:flex-row md:items-start gap-6 md:gap-8 min-w-0">
          {/* Column 1: Athlete Identity, Alias Slot & Dataset Toggles */}
          <div className="flex items-start gap-3 sm:gap-4 w-full md:w-[380px] md:shrink-0 min-w-0">
            <div className="bg-app-tertiary rounded-full p-2.5 sm:p-4 flex-shrink-0">
              <User className="h-8 w-8 sm:h-12 sm:w-12 text-app-secondary" />
            </div>
            <div className="flex flex-col min-w-0">
              <FlaggableTarget
                target={{
                  key: `athlete_name:${pageDataSource}:${pageEntityId}`,
                  target_data_source: pageDataSource,
                  target_entity_type: 'athlete_name',
                  target_entity_id: pageEntityId || null,
                  label: `Athlete Name: ${athlete.displayName}`,
                  sub_label: 'Name spelling, formatting, or identity',
                  target_snapshot: {
                    athlete_name: athlete.displayName,
                    lifter_id: athlete.lifter_id ?? null,
                    membership_number: athlete.membership_number ?? null,
                    birth_year: birthYear ?? null,
                    gender: athlete.gender ?? null,
                  },
                  issue_category: 'name_spelling',
                }}
              >
                <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                  <h1 className="text-2xl sm:text-3xl font-bold text-app-primary leading-tight break-words">{athlete.displayName}</h1>
                  {canInlineEditName && (
                    <>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditNameOpen(true);
                        }}
                        title="Admin: Edit canonical name & former names"
                        className="p-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-hover text-app-muted hover:text-accent-primary transition-colors cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRebuildShard();
                        }}
                        disabled={
                          shardRebuildState === 'queuing' ||
                          shardRebuildState === 'queued' ||
                          shardRebuildState === 'running'
                        }
                        title="Admin: Rebuild this athlete's profile shard"
                        className="p-1.5 rounded-lg border border-app-primary bg-app-secondary hover:bg-app-hover text-app-muted hover:text-amber-400 transition-colors cursor-pointer shrink-0 disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {shardRebuildState === 'queuing' ||
                        shardRebuildState === 'queued' ||
                        shardRebuildState === 'running' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </>
                  )}
                </div>
                {canInlineEditName && shardRebuildState !== 'idle' && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`inline-flex items-center gap-1.5 text-xs mb-2 px-2.5 py-1 rounded-lg border w-fit ${
                      shardRebuildState === 'succeeded'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                        : shardRebuildState === 'failed'
                        ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                    }`}
                  >
                    {shardRebuildState === 'succeeded' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : shardRebuildState === 'failed' ? (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    )}
                    <span>{shardRebuildMessage || 'Rebuilding shard...'}</span>
                    {shardRebuildState === 'succeeded' && (
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="ml-1 underline font-semibold hover:text-emerald-200 cursor-pointer"
                      >
                        Refresh
                      </button>
                    )}
                  </div>
                )}
              </FlaggableTarget>

              {showAliasSlot && (
                <div
                  className={`flex flex-col gap-1 mb-2 ${
                    hasToggleGatedAliases ? 'min-h-[20px]' : ''
                  }`}
                >
                  {sameFederationFormerNames.length > 0 && (
                    <div className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-slate-400 font-medium">
                      <History className="w-3.5 h-3.5 text-gray-600 dark:text-slate-400 flex-shrink-0" />
                      <span>
                        Formerly competed as{' '}
                        <span className="text-gray-900 dark:text-slate-200 font-semibold">
                          {sameFederationFormerNames.map((hn, idx) => (
                            <span key={`${hn.name}-${idx}`}>
                              {idx > 0 && ', '}
                              {hn.name}
                              {formatYearSpan(hn.start_year, hn.end_year, hn.updated_year)}
                            </span>
                          ))}
                        </span>
                      </span>
                    </div>
                  )}
                  {crossFederationNameGroups.map((group) => (
                    <div
                      key={group.source}
                      className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-slate-400 font-medium"
                    >
                      {group.source === 'iwf' ? (
                        <Globe className="w-3.5 h-3.5 text-gray-600 dark:text-slate-400 flex-shrink-0" />
                      ) : (
                        <History className="w-3.5 h-3.5 text-gray-600 dark:text-slate-400 flex-shrink-0" />
                      )}
                      <span>
                        {group.prefix}{' '}
                        <span className="text-gray-900 dark:text-slate-200 font-semibold">
                          {group.entries.map((hn, idx) => (
                            <span key={`${hn.name}-${idx}`}>
                              {idx > 0 && ', '}
                              {hn.name}
                              {formatYearSpan(hn.start_year, hn.end_year, hn.updated_year)}
                            </span>
                          ))}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Dataset Toggles directly under Athlete Name */}
              {hasAnyToggle && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-1">
                  {hasUsawToggle && setShowUsawResults && (
                    <label className="flex items-center space-x-2.5 cursor-pointer">
                      <div className="relative">
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={showUsawResults}
                          onChange={(e) => setShowUsawResults(e.target.checked)}
                        />
                        <div className={`block w-9 h-5 rounded-full transition-colors ${showUsawResults ? 'bg-accent-primary' : 'bg-app-surface border border-app-secondary'}`}></div>
                        <div className={`absolute left-0.5 top-0.5 bg-white w-4 h-4 rounded-full transition-transform ${showUsawResults ? 'transform translate-x-4' : ''}`}></div>
                      </div>
                      <span className="text-xs font-medium text-app-secondary select-none text-nowrap">
                        Include USAW Results
                      </span>
                    </label>
                  )}

                  {hasIwfToggle && setShowIwfResults && (
                    <label className="flex items-center space-x-2.5 cursor-pointer">
                      <div className="relative">
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={showIwfResults}
                          onChange={(e) => setShowIwfResults(e.target.checked)}
                        />
                        <div className={`block w-9 h-5 rounded-full transition-colors ${showIwfResults ? 'bg-accent-primary' : 'bg-app-surface border border-app-secondary'}`}></div>
                        <div className={`absolute left-0.5 top-0.5 bg-white w-4 h-4 rounded-full transition-transform ${showIwfResults ? 'transform translate-x-4' : ''}`}></div>
                      </div>
                      <span className="text-xs font-medium text-app-secondary select-none text-nowrap">
                        Include IWF Results
                      </span>
                    </label>
                  )}

                  {hasOwlcmsToggle && setShowOwlcmsResults && (
                    <label className="flex items-center space-x-2.5 cursor-pointer">
                      <div className="relative">
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={showOwlcmsResults}
                          onChange={(e) => setShowOwlcmsResults(e.target.checked)}
                        />
                        <div className={`block w-9 h-5 rounded-full transition-colors ${showOwlcmsResults ? 'bg-accent-primary' : 'bg-app-surface border border-app-secondary'}`}></div>
                        <div className={`absolute left-0.5 top-0.5 bg-white w-4 h-4 rounded-full transition-transform ${showOwlcmsResults ? 'transform translate-x-4' : ''}`}></div>
                      </div>
                      <span className="text-xs font-medium text-app-secondary select-none text-nowrap">
                        Include owlcms Results
                      </span>
                    </label>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Column 2: Structured Demographic Information */}
          <div className="min-w-0">
            <FlaggableTarget
              target={{
                key: `athlete_metadata:${pageDataSource}:${pageEntityId}`,
                target_data_source: pageDataSource,
                target_entity_type: 'athlete_metadata',
                target_entity_id: pageEntityId || null,
                label: `Profile Metadata: ${athlete.displayName}`,
                sub_label: 'Birth year, gender, affiliation, or membership details',
                target_snapshot: {
                  athlete_name: athlete.displayName,
                  lifter_id: athlete.lifter_id ?? null,
                  membership_number: athlete.membership_number ?? null,
                  birth_year: birthYear ?? null,
                  gender: athlete.gender ?? null,
                  club: recentInfo.club || athlete.club_name || null,
                  wso: recentInfo.wso || null,
                  country: athlete.nation || representedCountries.join(', ') || null,
                },
                issue_category: 'other',
              }}
            >
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2">
                {demographicItems.map((item, idx) => (
                  <div
                    key={`${item.label}-${idx}`}
                    className={item.fullWidth ? 'col-span-2 min-w-0' : 'min-w-0'}
                  >
                    <dt className="text-[11px] uppercase tracking-wide text-gray-600 dark:text-slate-400 font-medium leading-tight">
                      {item.label}
                    </dt>
                    <dd className="text-sm font-medium text-app-primary leading-snug break-words">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </FlaggableTarget>
          </div>
        </div>

        {/* Column 3 & 4: OWLanalytics Internal Links (when available) + Right-Aligned External Links */}
        {(hasInternalLinks || hasExternalLinks) && (
          <div className="flex flex-col sm:flex-row items-start gap-4 sm:gap-6 w-full lg:w-auto lg:shrink-0 lg:ml-auto pt-4 border-t border-app-secondary/40 lg:pt-0 lg:border-t-0">
            {hasInternalLinks && (
              <div className="flex flex-col w-full lg:w-auto lg:shrink-0">
                <div className="flex flex-col gap-2 w-full lg:w-auto lg:items-end">
                  <p className="text-xs font-semibold text-app-secondary border-b border-app-secondary pb-0.5 mb-1 self-stretch lg:text-right whitespace-nowrap">
                    OWLanalytics Internal Links
                  </p>
                  <div className="flex flex-wrap gap-2 lg:flex-col lg:items-end">
                    {hasUsawInternalLink && (
                      <Link
                        href={`/athlete/${athlete.membership_number || `u-${athlete.linked_usaw_id}`}`}
                        className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary hover:border-app-primary rounded-md text-app-secondary hover:text-app-primary transition-colors text-sm whitespace-nowrap"
                      >
                        <User className="h-3.5 w-3.5 shrink-0" />
                        <span>USAW Profile</span>
                      </Link>
                    )}

                    {hasIwfInternalLink && (
                      <Link
                        href={`/athlete/iwf/${athlete.linked_iwf_id}`}
                        className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary hover:border-app-primary rounded-md text-app-secondary hover:text-app-primary transition-colors text-sm whitespace-nowrap"
                      >
                        <Globe className="h-3.5 w-3.5 shrink-0" />
                        <span>IWF Profile</span>
                      </Link>
                    )}

                    {legacyIwfProfileLinks.map((p) => (
                      <Link
                        key={p.id}
                        href={`/athlete/iwf/${p.id}`}
                        className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary hover:border-app-primary rounded-md text-app-secondary hover:text-app-primary transition-colors text-sm whitespace-nowrap"
                      >
                        <User className="h-3.5 w-3.5 shrink-0" />
                        <span>IWF Results{iwfProfiles.length > 1 ? ` (${p.id})` : ''}</span>
                      </Link>
                    ))}

                    {hasFallbackIwfInternalLink && (
                      <Link
                        href={`/athlete/iwf/${iwfResults[0].iwf_lifter_id}`}
                        className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary hover:border-app-primary rounded-md text-app-secondary hover:text-app-primary transition-colors text-sm whitespace-nowrap"
                      >
                        <User className="h-3.5 w-3.5 shrink-0" />
                        <span>IWF Results</span>
                      </Link>
                    )}

                    {hasOwlcmsInternalLink && (
                      <Link
                        href={`/athlete/owlcms/${linkedOwlcmsId}`}
                        className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary hover:border-app-primary rounded-md text-app-secondary hover:text-app-primary transition-colors text-sm whitespace-nowrap"
                      >
                        <Dumbbell className="h-3.5 w-3.5 shrink-0" />
                        <span>OWLCMS Profile</span>
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            )}

            {hasExternalLinks && (
              <div className="flex flex-col w-full lg:w-auto lg:shrink-0 lg:items-end">
                <div className="flex flex-col gap-2 w-full lg:w-auto lg:items-end">
                  <p className="text-xs font-semibold text-app-secondary border-b border-app-secondary pb-0.5 mb-1 self-stretch lg:text-right whitespace-nowrap">
                    External Links
                  </p>
                  <div className="flex flex-wrap gap-2 lg:flex-col lg:items-end">
            {validExternalLinks.length > 0 ? (
              validExternalLinks.map((link, idx) => {
                const isUsawLink = link.type === 'usaw';
                const isIwfLink = link.type === 'iwf';
                const sport80InternalId = isUsawLink
                  ? getSport80InternalId(link)
                  : null;
                const linkLabel = isUsawLink
                  ? 'USAW Official Profile'
                  : isIwfLink
                    ? 'IWF Official Profile'
                    : 'External Link';
                let renderedLabel = linkLabel;
                if (isUsawLink && externalUsawLinks.length > 1) {
                  const memberKey =
                    link.membership_number !== null &&
                    link.membership_number !== undefined
                      ? String(link.membership_number).trim()
                      : '';
                  const usawIndex = externalUsawLinks.indexOf(link) + 1;
                  renderedLabel =
                    memberKey && usawMembershipCounts.get(memberKey) === 1
                      ? `${linkLabel} (Member #${memberKey})`
                      : `${linkLabel} ${usawIndex}`;
                } else if (isIwfLink && externalIwfLinks.length > 1) {
                  const iwfKey =
                    link.iwf_lifter_id !== null &&
                    link.iwf_lifter_id !== undefined
                      ? String(link.iwf_lifter_id).trim()
                      : '';
                  const iwfIndex = externalIwfLinks.indexOf(link) + 1;
                  renderedLabel =
                    iwfKey && iwfIdCounts.get(iwfKey) === 1
                      ? `${linkLabel} (ID #${iwfKey})`
                      : `${linkLabel} ${iwfIndex}`;
                }
                const renderedLink = (
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center space-x-2 px-3 py-1.5 lg:px-0 lg:py-0 border border-app-secondary lg:border-0 rounded-md lg:rounded-none hover:bg-app-tertiary lg:hover:bg-transparent text-app-secondary lg:text-app-tertiary hover:text-app-primary lg:hover:text-accent-primary transition-colors text-sm max-w-full"
                  >
                    <ExternalLink className="h-3.5 w-3.5 lg:h-4 lg:w-4 shrink-0" />
                    <span className="truncate">{renderedLabel}</span>
                  </a>
                );

                if (!isUsawLink || !sport80InternalId) {
                  return React.cloneElement(renderedLink, {
                    key: `external-link:${link.type || 'other'}:${idx}`,
                  });
                }

                return (
                  <FlaggableTarget
                    key={`external-link:usaw:${sport80InternalId}:${idx}`}
                    inline
                    target={{
                      key: `external_profile_link:usaw:${sport80InternalId}`,
                      target_data_source: 'usaw',
                      target_entity_type: 'external_profile_link',
                      target_entity_id: sport80InternalId,
                      label: `${renderedLabel}: ${athlete.displayName}`,
                      sub_label:
                        'Specific USAW official profile connected to this athlete page',
                      target_snapshot: {
                        lifter_id: link.lifter_id ?? null,
                        membership_number:
                          link.membership_number ?? null,
                        internal_id: sport80InternalId,
                        url: link.url,
                        athlete_name: athlete.displayName,
                      },
                      issue_category: 'combined_same_name_athletes',
                      related_entities: [],
                    }}
                  >
                    {renderedLink}
                  </FlaggableTarget>
                );
              })
            ) : (
              <>
                {athlete.internal_id &&
                  renderLegacyUsawLink(
                    athlete.internal_id,
                    `USAW Official Profile${athlete.internal_id_2 ? ' 1' : ''}`,
                    `legacy-usaw-link:${athlete.internal_id}`
                  )}
                {athlete.internal_id_2 &&
                  renderLegacyUsawLink(
                    athlete.internal_id_2,
                    'USAW Official Profile 2',
                    `legacy-usaw-link:${athlete.internal_id_2}`
                  )}
                {athlete.linked_iwf_id && (
                  <a
                    href={`https://iwf.sport/weightlifting_/athletes-bios/?athlete_id=${athlete.linked_iwf_id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center space-x-2 px-3 py-1.5 lg:px-0 lg:py-0 border border-app-secondary lg:border-0 rounded-md lg:rounded-none hover:bg-app-tertiary lg:hover:bg-transparent text-app-secondary lg:text-app-tertiary hover:text-app-primary lg:hover:text-accent-primary transition-colors text-sm max-w-full"
                  >
                    <ExternalLink className="h-3.5 w-3.5 lg:h-4 lg:w-4 shrink-0" />
                    <span className="truncate">IWF Official Profile</span>
                  </a>
                )}
                {!athlete.linked_iwf_id && iwfProfiles.map((p) => p.url && (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center space-x-2 px-3 py-1.5 lg:px-0 lg:py-0 border border-app-secondary lg:border-0 rounded-md lg:rounded-none hover:bg-app-tertiary lg:hover:bg-transparent text-app-secondary lg:text-app-tertiary hover:text-app-primary lg:hover:text-accent-primary transition-colors text-sm max-w-full"
                  >
                    <ExternalLink className="h-3.5 w-3.5 lg:h-4 lg:w-4 shrink-0" />
                    <span className="truncate">IWF Official Profile{iwfProfiles.filter(x => x.url).length > 1 ? ` (${p.id})` : ''}</span>
                  </a>
                ))}
              </>
            )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Admin Inline Canonical Name & Former Names Editor Modal */}
      {canInlineEditName && (
        <AthleteNameOverridesModal
          open={editNameOpen}
          onClose={() => setEditNameOpen(false)}
          source={pageDataSource as 'usaw' | 'iwf' | 'owlcms'}
          entityId={pageEntityId}
          currentDisplayName={athlete.displayName}
          knownHistoricalNames={knownHistoricalNames}
          initialOverrides={athlete.name_overrides ?? null}
          onSaved={() => {
            setTimeout(() => {
              if (typeof window !== 'undefined') {
                window.location.reload();
              }
            }, 1500);
          }}
        />
      )}
    </div>
  );
}
