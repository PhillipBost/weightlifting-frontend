"use client";

import React from 'react';
import Link from 'next/link';
import { User, MapPin, Dumbbell, ExternalLink, Globe, History } from 'lucide-react';
import { CANONICAL_COUNTRY_NAMES } from '@/types/federation';
import { FlaggableTarget } from '@/app/components/reporting/FlaggableTarget';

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

  if (!athlete) return null;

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
                  membership_number: athlete.membership_number ?? null,
                  birth_year: birthYear ?? null,
                  gender: athlete.gender ?? null,
                },
                issue_category: 'name_spelling',
              }}
            >
              <h1 className="text-3xl font-bold text-app-primary mb-2">{athlete.displayName}</h1>
            </FlaggableTarget>
            {athlete.historical_names && athlete.historical_names.length > 0 ? (
              <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium mb-2">
                <History className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                <span>
                  Formerly competed as{' '}
                  <span className="text-slate-200 font-semibold">
                    {athlete.historical_names.map((hn: any, idx: number) => {
                      const span = hn.start_year
                        ? (hn.end_year && hn.end_year !== hn.start_year ? ` (${hn.start_year}–${hn.end_year})` : ` (${hn.start_year})`)
                        : '';
                      return (
                        <span key={hn.name || idx}>
                          {idx > 0 && ', '}
                          {hn.name}{span}
                        </span>
                      );
                    })}
                  </span>
                </span>
              </div>
            ) : athlete.former_names && athlete.former_names.length > 0 ? (
              <div className="flex items-center gap-1.5 text-xs text-slate-400 font-medium mb-2">
                <History className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                <span>
                  Formerly competed as{' '}
                  <span className="text-slate-200 font-semibold">
                    {athlete.former_names.map((fn: any, idx: number) => {
                      const yearSpan = fn.start_year
                        ? (fn.end_year && fn.end_year !== fn.start_year ? ` (${fn.start_year}–${fn.end_year})` : ` (${fn.start_year})`)
                        : (fn.updated_year ? ` (${fn.updated_year})` : '');
                      return (
                        <span key={fn.name || idx}>
                          {idx > 0 && ', '}
                          {fn.name}{yearSpan}
                        </span>
                      );
                    })}
                  </span>
                </span>
              </div>
            ) : null}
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
            {athlete.external_links && athlete.external_links.length > 0 ? (
              athlete.external_links.map((link: any, idx: number) => {
                // Fix for incorrect Sport80 URL format coming from legacy data
                let url = link.url;
                if (link.type === 'usaw' && athlete.internal_id) {
                  url = `https://usaweightlifting.sport80.com/public/rankings/member/${athlete.internal_id}`;
                }
                
                return (
                  <a
                    key={`ext-${idx}`}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center space-x-2 text-app-tertiary hover:text-accent-primary transition-colors text-sm"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>
                      {link.type === 'usaw' ? 'USAW Official Profile' : 
                       link.type === 'iwf' ? 'IWF Official Profile' : 
                       'External Link'}
                    </span>
                  </a>
                );
              })
            ) : (
              <>
                {athlete.internal_id && (
                  <a
                    href={`https://usaweightlifting.sport80.com/public/rankings/member/${athlete.internal_id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center space-x-2 text-app-tertiary hover:text-accent-primary transition-colors text-sm"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>USAW Official Profile{athlete.internal_id_2 ? ' 1' : ''}</span>
                  </a>
                )}
                {athlete.internal_id_2 && (
                  <a
                    href={`https://usaweightlifting.sport80.com/public/rankings/member/${athlete.internal_id_2}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center space-x-2 text-app-tertiary hover:text-accent-primary transition-colors text-sm"
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>USAW Official Profile 2</span>
                  </a>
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
