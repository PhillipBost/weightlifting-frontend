"use client";

import React from 'react';
import Link from 'next/link';
import { User, MapPin, Dumbbell, ExternalLink, Globe, History } from 'lucide-react';
import { CANONICAL_COUNTRY_NAMES } from '@/types/federation';
import { FlaggableTarget } from '@/app/components/reporting/FlaggableTarget';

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
  const representedCountries = React.useMemo(() => {
    const codes = new Set<string>();
    if (athlete?.nation_code) codes.add(athlete.nation_code.toUpperCase());
    (owlcmsResults || []).forEach((r: any) => {
      const c = r.country || r.country_code || r.nation_code;
      if (c && typeof c === 'string' && c.length <= 4) codes.add(c.toUpperCase());
    });
    (iwfResults || []).forEach((r: any) => {
      const c = r.country || r.country_code || r.nation;
      if (c && typeof c === 'string' && c.length <= 4) codes.add(c.toUpperCase());
    });
    return Array.from(codes).map(code => {
      const name = CANONICAL_COUNTRY_NAMES[code];
      return name ? `${name} (${code})` : code;
    });
  }, [athlete, owlcmsResults, iwfResults]);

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

  const { sameFederationFormerNames, crossFederationNameGroups } = React.useMemo(() => {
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

    const former: HistoricalNameEntry[] = [];
    const crossBySource = new Map<string, HistoricalNameEntry[]>();
    const seenKeys = new Set<string>();

    for (const entry of rawEntries) {
      const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
      if (!name) continue;
      const nameKey = normalizeNameKey(name);
      if (!nameKey || nameKey === displayNameKey) continue;

      const src =
        typeof entry.source === 'string' && entry.source.trim()
          ? entry.source.trim().toLowerCase()
          : activeSource;
      if (!isSourceVisible(src)) continue;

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
      owlcms: 'Listed in owlcms results as',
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
    };
  }, [
    athlete?.historical_names,
    athlete?.former_names,
    athlete?.displayName,
    pageDataSource,
    forceIwfMode,
    forceOwlcmsMode,
    showUsawResults,
    showIwfResults,
    showOwlcmsResults,
  ]);

  if (!athlete) return null;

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
        className="flex items-center space-x-2 text-app-tertiary hover:text-accent-primary transition-colors text-sm"
      >
        <ExternalLink className="h-4 w-4" />
        <span>{label}</span>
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

  return (
    <div className="card-primary mb-8">
      <div className="flex flex-col md:flex-row md:items-start w-full">
        {/* Athlete Info */}
        <div className="flex items-start space-x-6 flex-1">
          <div className="bg-app-tertiary rounded-full p-4 flex-shrink-0">
            <User className="h-12 w-12 text-app-secondary" />
          </div>
          <div className="flex flex-col flex-1 min-w-0">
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
              <h1 className="text-3xl font-bold text-app-primary mb-2">{athlete.displayName}</h1>
            </FlaggableTarget>
            {(sameFederationFormerNames.length > 0 || crossFederationNameGroups.length > 0) && (
              <div className="flex flex-col gap-1 mb-2">
                {sameFederationFormerNames.length > 0 && (
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium">
                    <History className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span>
                      Formerly competed as{' '}
                      <span className="text-slate-200 font-semibold">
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
                    className="flex items-center gap-1.5 text-xs text-slate-400 font-medium"
                  >
                    {group.source === 'iwf' ? (
                      <Globe className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    ) : (
                      <History className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    )}
                    <span>
                      {group.prefix}{' '}
                      <span className="text-slate-200 font-semibold">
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
              <div className="flex flex-col gap-1 text-sm text-app-secondary">
              {(forceOwlcmsMode || forceIwfMode || athlete.membership_number || athlete.gender) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {forceOwlcmsMode ? (
                    <>
                      <div className="flex items-center space-x-1">
                        <span>owlcms Competitor #{currentOwlcmsId?.replace('owlcms-', '') || athlete.linked_owlcms_id || athlete.lifter_id}</span>
                      </div>
                      {athlete.gender && (
                        <div className="flex items-center space-x-1">
                          <span>{athlete.gender === 'M' ? 'Male' : 'Female'}</span>
                        </div>
                      )}
                    </>
                  ) : forceIwfMode ? (
                    <>
                      <div className="flex items-center space-x-1">
                        <span>IWF Athlete ID: {currentIwfId?.replace('iwf-', '')}</span>
                      </div>
                      {athlete.gender && (
                        <div className="flex items-center space-x-1">
                          <span>{athlete.gender === 'M' ? 'Male' : 'Female'}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {athlete.membership_number && (
                        <div className="flex items-center space-x-1">
                          <span>USAW Membership #{athlete.membership_number}</span>
                        </div>
                      )}
                      {athlete.gender && (
                        <div className="flex items-center space-x-1">
                          <span>{athlete.gender === 'M' ? 'Male' : 'Female'}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {(birthYear || currentCompetitionAge !== null) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {birthYear && (
                    <div className="flex items-center space-x-1">
                      <span>Birth Year: {birthYear}</span>
                    </div>
                  )}
                  {currentCompetitionAge !== null && (
                    <div className="flex items-center space-x-1">
                      <span>Current Competition Age: {currentCompetitionAge}</span>
                    </div>
                  )}
                </div>
              )}

              {((forceOwlcmsMode && (athlete.club_name || representedCountries.length > 0)) ||
                (forceIwfMode && (athlete.nation_code || athlete.nation)) ||
                (!forceOwlcmsMode && !forceIwfMode && (recentInfo.wso || recentInfo.club))) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {forceOwlcmsMode ? (
                    <>
                      {athlete.club_name && (
                        <div className="flex items-center space-x-1">
                          <Dumbbell className="h-4 w-4" />
                          <span>Club: {athlete.club_name}</span>
                        </div>
                      )}
                      {representedCountries.length > 0 && (
                        <div className="flex items-center space-x-1">
                          <MapPin className="h-4 w-4" />
                          <span>
                            {representedCountries.length > 1 ? 'Countries:' : 'Country:'}{' '}
                            {representedCountries.join(' • ')}
                          </span>
                        </div>
                      )}
                    </>
                  ) : forceIwfMode ? (
                    <>
                      {athlete.nation_code && (
                        <div className="flex items-center space-x-1">
                          <MapPin className="h-4 w-4" />
                          <span>Country Code: {athlete.nation_code}</span>
                        </div>
                      )}
                      {athlete.nation && (
                        <div className="flex items-center space-x-1">
                          <Dumbbell className="h-4 w-4" />
                          <span>Country: {athlete.nation}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {recentInfo.wso && (
                        <div className="flex items-center space-x-1">
                          <MapPin className="h-4 w-4" />
                          <span>WSO: {recentInfo.wso}</span>
                        </div>
                      )}
                      {recentInfo.club && (
                        <div className="flex items-center space-x-1">
                          <Dumbbell className="h-4 w-4" />
                          <span>Barbell Club: {recentInfo.club}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-x-4 gap-y-1">
                <div className="flex items-center space-x-1">
                  <span>Total Participations: {results.length}</span>
                </div>
              </div>
              </div>
            </FlaggableTarget>
          </div>
        </div>

        {/* Internal Navigation Links & Toggle */}
        {(iwfProfiles.length > 0 || iwfResults.length > 0 || athlete.linked_usaw_id || athlete.linked_iwf_id || linkedOwlcmsId || (owlcmsResults && owlcmsResults.length > 0) || (forceOwlcmsMode && (athlete.linked_usaw_id || athlete.linked_iwf_id))) && (
          <div className="flex flex-col gap-3 my-4 md:my-0 md:pt-2 items-start justify-center px-4">
            {/* Profile Navigation Links */}
            <div className="flex flex-col gap-2 items-start">
              {/* Primary USAW Forward-Link */}
              {(forceIwfMode || forceOwlcmsMode) && (athlete.linked_usaw_id || athlete.membership_number) && (
                <Link
                  href={`/athlete/${athlete.membership_number || `u-${athlete.linked_usaw_id}`}`}
                  className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary rounded-md text-app-secondary hover:text-white transition-colors text-sm"
                >
                  <User className="h-3.5 w-3.5" />
                  <span>View USAW Profile</span>
                </Link>
              )}

              {/* Primary IWF Forward-Link */}
              {!forceIwfMode && athlete.linked_iwf_id && (
                <Link
                  href={`/athlete/iwf/${athlete.linked_iwf_id}`}
                  className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary rounded-md text-app-secondary hover:text-white transition-colors text-sm"
                >
                  <Globe className="h-3.5 w-3.5" />
                  <span>View IWF Profile</span>
                </Link>
              )}

              {/* Legacy IWF Profiles Array (if primary link is missing) */}
              {!forceIwfMode && !forceOwlcmsMode && !athlete.linked_iwf_id && iwfProfiles
                .filter(p => {
                  const cleanCurrentId = currentIwfId?.replace('iwf-', '');
                  const cleanProfileId = String(p.id).replace('iwf-', '');
                  return !cleanCurrentId || cleanProfileId !== cleanCurrentId;
                })
                .map((p) => (
                  <Link
                    key={p.id}
                    href={`/athlete/iwf/${p.id}`}
                    className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary rounded-md text-app-secondary hover:text-white transition-colors text-sm"
                  >
                    <User className="h-3.5 w-3.5" />
                    <span>View Linked IWF Results{iwfProfiles.length > 1 ? ` (${p.id})` : ''}</span>
                  </Link>
                ))}
              
              {/* Fallback link if results exist but profile metadata is missing */}
              {!forceIwfMode && !forceOwlcmsMode && !athlete.linked_iwf_id && iwfProfiles.length === 0 && iwfResults.length > 0 && iwfResults[0].iwf_lifter_id && (
                <Link
                  href={`/athlete/iwf/${iwfResults[0].iwf_lifter_id}`}
                  className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary rounded-md text-app-secondary hover:text-white transition-colors text-sm"
                >
                  <User className="h-3.5 w-3.5" />
                  <span>View Linked IWF Results</span>
                </Link>
              )}

              {/* Link to owlcms Profile */}
              {!forceOwlcmsMode && linkedOwlcmsId && (
                <Link
                  href={`/athlete/owlcms/${linkedOwlcmsId}`}
                  className="inline-flex items-center space-x-2 px-3 py-1.5 bg-transparent hover:bg-app-tertiary border border-app-secondary rounded-md text-app-secondary hover:text-white transition-colors text-sm"
                >
                  <Dumbbell className="h-3.5 w-3.5" />
                  <span>View owlcms Profile</span>
                </Link>
              )}
            </div>

            {/* Dataset Toggles */}
            <div className="flex flex-col gap-2 items-start">
              {/* USAW Results Toggle (in IWF or OWLCMS mode) */}
              {(forceIwfMode || forceOwlcmsMode) && (athlete.linked_usaw_id || athlete.membership_number || (athlete.usaw_results && athlete.usaw_results.length > 0)) && setShowUsawResults && (
                <label className="flex items-center space-x-3 cursor-pointer">
                  <div className="relative">
                    <input 
                      type="checkbox" 
                      className="sr-only" 
                      checked={showUsawResults}
                      onChange={(e) => setShowUsawResults(e.target.checked)}
                    />
                    <div className={`block w-10 h-6 rounded-full transition-colors ${showUsawResults ? 'bg-accent-primary' : 'bg-app-surface border border-app-secondary'}`}></div>
                    <div className={`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${showUsawResults ? 'transform translate-x-4' : ''}`}></div>
                  </div>
                  <span className="text-sm font-medium text-app-secondary select-none text-nowrap">
                    Include USAW Results
                  </span>
                </label>
              )}

              {/* IWF Results Toggle (in USAW or OWLCMS mode) */}
              {!forceIwfMode && (athlete.linked_iwf_id || (athlete.iwf_results && athlete.iwf_results.length > 0) || iwfResults.length > 0) && setShowIwfResults && (
                <label className="flex items-center space-x-3 cursor-pointer">
                  <div className="relative">
                    <input 
                      type="checkbox" 
                      className="sr-only" 
                      checked={showIwfResults}
                      onChange={(e) => setShowIwfResults(e.target.checked)}
                    />
                    <div className={`block w-10 h-6 rounded-full transition-colors ${showIwfResults ? 'bg-accent-primary' : 'bg-app-surface border border-app-secondary'}`}></div>
                    <div className={`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${showIwfResults ? 'transform translate-x-4' : ''}`}></div>
                  </div>
                  <span className="text-sm font-medium text-app-secondary select-none text-nowrap">
                    Include IWF Results
                  </span>
                </label>
              )}

              {/* owlcms Results Toggle (in USAW or IWF mode) */}
              {!forceOwlcmsMode && owlcmsResults && owlcmsResults.length > 0 && setShowOwlcmsResults && (
                <label className="flex items-center space-x-3 cursor-pointer">
                  <div className="relative">
                    <input 
                      type="checkbox" 
                      className="sr-only" 
                      checked={showOwlcmsResults}
                      onChange={(e) => setShowOwlcmsResults(e.target.checked)}
                    />
                    <div className={`block w-10 h-6 rounded-full transition-colors ${showOwlcmsResults ? 'bg-accent-primary' : 'bg-app-surface border border-app-secondary'}`}></div>
                    <div className={`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${showOwlcmsResults ? 'transform translate-x-4' : ''}`}></div>
                  </div>
                  <span className="text-sm font-medium text-app-secondary select-none text-nowrap">
                    Include owlcms Results
                  </span>
                </label>
              )}
            </div>
          </div>
        )}

        {/* External Profile Links */}
        <div className="flex flex-col mt-4 md:mt-0 md:items-end flex-1">
          <div className="flex flex-col gap-2 items-end">
            <p className="text-xs font-semibold text-app-secondary border-b border-app-secondary pb-0.5 mb-1 self-stretch text-right">External Links</p>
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
                    className="flex items-center space-x-2 text-app-tertiary hover:text-accent-primary transition-colors text-sm"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>{renderedLabel}</span>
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
                    className="flex items-center space-x-2 text-app-tertiary hover:text-accent-primary transition-colors text-sm"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>IWF Official Profile</span>
                  </a>
                )}
                {!athlete.linked_iwf_id && iwfProfiles.map((p) => p.url && (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center space-x-2 text-app-tertiary hover:text-accent-primary transition-colors text-sm"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>IWF Official Profile{iwfProfiles.filter(x => x.url).length > 1 ? ` (${p.id})` : ''}</span>
                  </a>
                ))}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
