"use client";

import React, { useState, useMemo } from 'react';
import useSWR from 'swr';
import { AthleteHeader } from './AthleteHeader';
import { AthleteBests } from './AthleteBests';
import { AthleteCharts } from './AthleteCharts';
import { AthleteResults } from './AthleteResults';
import { AthleteAchievements } from './AthleteAchievements';
import { AthleteCard } from '../../../components/AthleteCard';
import { AuthGuard } from '../../../components/AuthGuard';
import { adaptIWFResult } from '@/lib/adapters/iwfAdapter';
import { HeaderSkeleton, BestsSkeleton, ChartsSkeleton, ResultsSkeleton } from './AthleteSkeleton';
import { DisambiguationUI } from './DisambiguationUI';
import { ROLES } from '@/lib/roles';
import { AthleteAchievementsData } from './types';
import { useRegisterReportingPage } from '@/app/components/reporting/ReportingModeProvider';
import { useAthleteAnnotations } from '@/app/hooks/usePublicAnnotations';
import { PublicAnnotationBanner } from '@/app/components/reporting/PublicAnnotationBanner';
import { normalizeDataSource } from '@/lib/reporting/sources';

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || 'Failed to fetch athlete data');
  }
  return res.json();
};

interface AthleteProfileWrapperProps {
  id: string;
  initialData?: any;
  forceIwfMode?: boolean;
  forceOwlcmsMode?: boolean;
}

/**
 * DETERMINISTIC HYDRATION WRAPPER (Chunk 3 & 4)
 * -------------------------------------------
 * This component handles the high-performance hydration path.
 * It fetches the consolidated JSON and maps it to the UI components
 * using the production-verified data adapter logic.
 */
export function AthleteProfileWrapper({ id, initialData, forceIwfMode = false, forceOwlcmsMode = false }: AthleteProfileWrapperProps) {
  const isOwlcmsMode = forceOwlcmsMode || id.startsWith('owlcms-');
  const { data: athleteData, error, isLoading } = useSWR(`/api/athlete/${encodeURIComponent(id)}`, fetcher, {
    fallbackData: initialData,
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    revalidateOnMount: !initialData,
    refreshInterval: 0,
    dedupingInterval: 60000,
    keepPreviousData: true,
  });

  const [showIwfResults, setShowIwfResults] = useState(forceIwfMode);
  const [showOwlcmsResults, setShowOwlcmsResults] = useState(isOwlcmsMode);
  const [showUsawResults, setShowUsawResults] = useState(!isOwlcmsMode && !forceIwfMode);
  const [currentPage, setCurrentPage] = useState(1);
  const [showAllColumns, setShowAllColumns] = useState(false);
  const [sortConfig, setSortConfig] = useState<{
    key: string | null;
    direction: 'asc' | 'desc';
  }>({ key: null, direction: 'asc' });

  // Comprehensive dataset across all federations for true career personal bests
  const allAvailableResults = useMemo(() => {
    if (!athleteData) return [];
    const usaw = (athleteData.usaw_results || []).map((r: any, idx: number) => ({
      ...r,
      _source: 'USAW',
      meets: r.meets || { Level: r.level || 'Unknown' },
      key: r.id || `usaw-${r.date}-${r.total}-${idx}`
    }));
    const iwf = (athleteData.iwf_results || []).map((r: any, idx: number) => ({
      ...adaptIWFResult(r),
      _source: 'IWF',
      key: r.id || `iwf-${r.date}-${r.total}-${idx}`
    }));
    const owlcms = (athleteData.owlcms_results || []).map((r: any, idx: number) => ({
      ...r,
      _source: 'owlcms',
      meets: { Level: 'Domestic / owlcms' },
      key: r.result_id ? `owlcms-${r.result_id}` : `owlcms-${r.meet_id}-${r.date}-${idx}`
    }));
    return [...owlcms, ...usaw, ...iwf];
  }, [athleteData]);

  const results = useMemo(() => {
    if (!athleteData) return [];
    
    const usaw = (athleteData.usaw_results || []).map((r: any, idx: number) => ({
      ...r,
      _source: 'USAW',
      // Phase 4.5 Shards now include native 'id' and 'meets'
      meets: r.meets || { Level: r.level || 'Unknown' },
      key: r.id || `usaw-${r.date}-${r.total}-${idx}`
    }));

    const iwf = (athleteData.iwf_results || []).map((r: any, idx: number) => ({
      ...adaptIWFResult(r),
      _source: 'IWF',
      // Phase 4.5 Shards provide native 'id', fallback to index-based key
      key: r.id || `iwf-${r.date}-${r.total}-${idx}`
    }));

    const owlcms = (athleteData.owlcms_results || []).map((r: any, idx: number) => ({
      ...r,
      _source: 'owlcms',
      meets: { Level: 'Domestic / owlcms' },
      key: r.result_id ? `owlcms-${r.result_id}` : `owlcms-${r.meet_id}-${r.date}-${idx}`
    }));

    let combined: any[] = [];
    if (isOwlcmsMode) {
      combined = [...owlcms];
      if (showUsawResults) combined.push(...usaw);
      if (showIwfResults) combined.push(...iwf);
    } else if (forceIwfMode) {
      combined = [...iwf];
      if (showUsawResults) combined.push(...usaw);
      if (showOwlcmsResults && owlcms.length > 0) combined.push(...owlcms);
    } else {
      combined = [...usaw];
      if (showIwfResults) combined.push(...iwf);
      if (showOwlcmsResults && owlcms.length > 0) combined.push(...owlcms);
    }
    
    return combined.sort((a: any, b: any) => 
      new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [athleteData, showIwfResults, showOwlcmsResults, showUsawResults, forceIwfMode, isOwlcmsMode]);

  // --- TOP-DOWN STABLE HYDRATION ORCHESTRATOR ---
  const [renderStep, setRenderStep] = React.useState(0);

  React.useEffect(() => {
    if (athleteData) {
      // Step 1: Header + Bests (Fast)
      const timer1 = setTimeout(() => {
        setRenderStep(prev => Math.max(prev, 1));
      }, 50);

      // Step 2: Charts Area (Mounts highcharts dynamic containers)
      const timer2 = setTimeout(() => {
        setRenderStep(prev => Math.max(prev, 2));
      }, 400);

      // Step 3: Results Table (Mounts long list at bottom)
      const timer3 = setTimeout(() => {
        setRenderStep(prev => Math.max(prev, 3));
      }, 800);

      return () => {
        clearTimeout(timer1);
        clearTimeout(timer2);
        clearTimeout(timer3);
      };
    }
  }, [athleteData]);

  // 2. Chart Transformation (Preserving Hover Logic)

  // 2. Chart Transformation (Preserving Hover Logic)
  const chartData = useMemo(() => {
    if (!results.length) return [];

    return results
      .filter((r: any) => r.date && (r.best_snatch || r.best_cj || r.total || r.qpoints))
      .sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime())
      .map((r: any) => {
        const baseData: any = {
          date: r.date,
          meet: r._source === 'IWF' ? `[IWF] ${r.meet_name || 'Unknown'}` : (r.meet_name || 'Unknown'),
          snatch: parseInt(r.best_snatch || '0') || null,
          cleanJerk: parseInt(r.best_cj || '0') || null,
          total: parseInt(r.total || '0') || null,
          bodyweight: parseFloat(r.body_weight_kg || '0') || null,
          qpoints: r.qpoints || null,
          qYouth: r.q_youth || null,
          qMasters: r.q_masters || null,
          gamxTotal: r.gamx_total || null,
          gamxS: r.gamx_s || null,
          gamxJ: r.gamx_j || null,
          gamxU: r.gamx_u || null,
          gamxA: r.gamx_a || null,
          gamxMasters: r.gamx_masters || null,
          gamxSm: r.gamx_sm ?? null,
          gamxJm: r.gamx_jm ?? null,
          shortDate: new Date(r.date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
          // Fidelity: Restore the competition age string for tooltips
          dateWithAge: r.competition_age
            ? `${new Date(r.date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })} (${r.competition_age})`
            : new Date(r.date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
          timestamp: new Date(r.date).getTime()
        };

        // Fidelity: Map Snatch Attempts (Good/Miss)
        [r.snatch_lift_1, r.snatch_lift_2, r.snatch_lift_3].forEach((att, i) => {
          if (att && att !== '0') {
            const w = parseInt(att);
            w > 0 ? (baseData[`snatchGood${i + 1}`] = w) : (baseData[`snatchMiss${i + 1}`] = Math.abs(w));
          }
        });

        // Fidelity: Map CJ Attempts (Good/Miss)
        [r.cj_lift_1, r.cj_lift_2, r.cj_lift_3].forEach((att, i) => {
          if (att && att !== '0') {
            const w = parseInt(att);
            w > 0 ? (baseData[`cjGood${i + 1}`] = w) : (baseData[`cjMiss${i + 1}`] = Math.abs(w));
          }
        });

        return baseData;
      });
  }, [results]);

  // --- LAYER 2.5: ACCESS CONTROL LOGIC ---
  const isElite = useMemo(() => {
    if (!results || results.length === 0) return false;
    
    const fourYearsAgo = new Date();
    fourYearsAgo.setFullYear(fourYearsAgo.getFullYear() - 4);
    
    return results.some((r: any) => {
      const level = (r.meets?.Level || r.level || '').toLowerCase();
      const meetName = (r.meet_name || '').toLowerCase();
      const date = new Date(r.date);

      // 1. Initial check: International/World level within 4 years
      const isInternational = date >= fourYearsAgo && (level.includes('international') || level.includes('world'));
      
      if (!isInternational) return false;

      // 2. Whitelist: These events do NOT trigger elite/restricted status
      const isWhitelisted = 
        meetName.includes('2025 umwf world championships') || 
        (meetName.includes('world') && meetName.includes('masters'));

      return !isWhitelisted;
    });
  }, [results]);

  // 3. Metadata Extraction (High-Speed Initial Paint)
  const athlete = useMemo(() => {
    if (!athleteData) return null;
    return {
      athlete_name: athleteData.athlete_name,
      usaw_name: athleteData.usaw_athlete_name || athleteData.usaw_name,
      iwf_name: athleteData.iwf_athlete_name || athleteData.iwf_name,
      owlcms_name: athleteData.owlcms_athlete_name || athleteData.owlcms_name,
      displayName: isOwlcmsMode
        ? (athleteData.owlcms_athlete_name || athleteData.owlcms_name || athleteData.athlete_name || (athleteData.first_name ? `${athleteData.first_name} ${athleteData.last_name || ''}`.trim() : `Athlete owlcms-${id}`))
        : forceIwfMode 
          ? (athleteData.iwf_athlete_name || athleteData.iwf_name || athleteData.athlete_name) 
          : (athleteData.usaw_athlete_name || athleteData.usaw_name || athleteData.athlete_name),
      membership_number: isOwlcmsMode
        ? (athleteData.linked_usaw_id || null)
        : (athleteData.linked_usaw_id || athleteData.membership_number),
      memberships: Array.isArray(athleteData.memberships) ? athleteData.memberships : [],
      lifter_id: athleteData.lifter_id ?? null,
      linked_usaw_id: athleteData.linked_usaw_id,
      linked_iwf_id: athleteData.linked_iwf_id,
      linked_owlcms_id: athleteData.linked_owlcms_id,
      owlcms_results: athleteData.owlcms_results || [],
      usaw_results: athleteData.usaw_results || [],
      iwf_results: athleteData.iwf_results || [],
      gender: athleteData.gender,
      nation_code: athleteData.country_code,
      nation: athleteData.country_name,
      club_name: athleteData.club_name,
      internal_id: athleteData.internal_id,
      internal_id_2: athleteData.internal_id_2,
      external_links: athleteData.external_links || [],
      iwf_profiles: (athleteData.iwf_profiles || []).map((p: any) => ({
        ...p,
        url: p.url || null
      })),
      achievements: athleteData.achievements as AthleteAchievementsData || null,
      birthYear: athleteData.birthYear,
      population_percentiles: athleteData.population_percentiles,
      historical_stats: athleteData.historical_stats,
      historical_names: athleteData.historical_names || [],
      former_names: athleteData.former_names || [],
      name_overrides: athleteData.name_overrides || null
    };
  }, [athleteData, forceIwfMode, isOwlcmsMode, id]);

  const personalBests = useMemo(() => {
    const dataset = allAvailableResults.length > 0 ? allAvailableResults : results;
    if (!dataset.length) return { 
      best_snatch: { value: 0, date: null }, 
      best_cj: { value: 0, date: null }, 
      best_total: { value: 0, date: null }, 
      best_q: { value: 0, label: 'N/A', color: 'var(--chart-qpoints)', date: null },
      best_gamx: { value: 0, label: 'N/A', color: 'var(--chart-gamx-total)', date: null }
    };

    const findBest = (list: any[], field: string) => {
      if (!list?.length) return null;
      return [...list]
        .filter(r => (parseFloat(r[field]) || 0) > 0)
        .sort((a, b) => {
          const valA = parseFloat(a[field]) || 0;
          const valB = parseFloat(b[field]) || 0;
          if (valB !== valA) return valB - valA;
          // Tie-break: most recent
          return new Date(b.date).getTime() - new Date(a.date).getTime();
        })[0] || null;
    };

    const bestSnatchObj = findBest(dataset, 'best_snatch');
    const bestCJObj = findBest(dataset, 'best_cj');
    const bestTotalObj = findBest(dataset, 'total');

    // Q-Score Logic (Points, Youth, Masters)
    const qScores = dataset.flatMap((r: any) => [
      { value: parseFloat(r.qpoints) || 0, label: 'Q-Points', color: 'var(--chart-qpoints)', date: r.date },
      { value: parseFloat(r.q_youth) || 0, label: 'Q-Youth', color: 'var(--chart-qyouth)', date: r.date },
      { value: parseFloat(r.q_masters) || 0, label: 'Q-Masters', color: 'var(--chart-qmasters)', date: r.date }
    ]);
    const bestQ = qScores.reduce((prev: any, curr: any) => (curr.value > prev.value) ? curr : prev, { value: 0, label: 'N/A', color: 'var(--chart-qpoints)', date: null });

    // GAMX Logic (Total, S, J, U, A, Masters, MS, MJ)
    const gamxScores = dataset.flatMap((r: any) => [
      { value: parseFloat(r.gamx_total) || 0, label: 'GAMX-Total', color: 'var(--chart-gamx-total)', date: r.date },
      { value: parseFloat(r.gamx_s) || 0, label: 'GAMX-S', color: 'var(--chart-gamx-s)', date: r.date },
      { value: parseFloat(r.gamx_j) || 0, label: 'GAMX-J', color: 'var(--chart-gamx-j)', date: r.date },
      { value: parseFloat(r.gamx_u) || 0, label: 'GAMX-U', color: 'var(--chart-gamx-u)', date: r.date },
      { value: parseFloat(r.gamx_a) || 0, label: 'GAMX-A', color: 'var(--chart-gamx-a)', date: r.date },
      { value: parseFloat(r.gamx_masters) || 0, label: 'GAMX-Masters', color: 'var(--chart-gamx-masters)', date: r.date },
      { value: parseFloat(r.gamx_sm) || 0, label: 'GAMX-MS', color: 'var(--chart-gamx-sm)', date: r.date },
      { value: parseFloat(r.gamx_jm) || 0, label: 'GAMX-MJ', color: 'var(--chart-gamx-jm)', date: r.date }
    ]);
    const bestGamx = gamxScores.reduce((prev: any, curr: any) => (curr.value > prev.value) ? curr : prev, { value: 0, label: 'N/A', color: 'var(--chart-gamx-total)', date: null });

    return {
      best_snatch: { value: parseFloat(bestSnatchObj?.best_snatch) || 0, date: bestSnatchObj?.date || null },
      best_cj: { value: parseFloat(bestCJObj?.best_cj) || 0, date: bestCJObj?.date || null },
      best_total: { value: parseFloat(bestTotalObj?.total) || 0, date: bestTotalObj?.date || null },
      best_q: bestQ,
      best_gamx: bestGamx
    };
  }, [allAvailableResults, results]);

  const recentInfo = useMemo(() => {
    if (!athleteData) return { wso: null, club: null };
    // Production Fallback: JSON root metadata -> recent result array
    return {
      wso: athleteData.wso || results.find((r: any) => r.wso && r.wso.trim() !== '')?.wso || null,
      club: athleteData.club_name || results.find((r: any) => r.club_name && r.club_name.trim() !== '')?.club_name || null
    };
  }, [athleteData, results]);

  const legendFlags = useMemo(() => ({
    hasQYouth: chartData?.some((d: any) => d.qYouth && d.qYouth > 0) || false,
    hasQMasters: chartData?.some((d: any) => d.qMasters && d.qMasters > 0) || false,
    hasGamxTotal: chartData?.some((d: any) => d.gamxTotal !== null) || false,
    hasGamxS: chartData?.some((d: any) => d.gamxS !== null) || false,
    hasGamxJ: chartData?.some((d: any) => d.gamxJ !== null) || false,
    hasGamxU: chartData?.some((d: any) => d.gamxU !== null) || false,
    hasGamxA: chartData?.some((d: any) => d.gamxA !== null) || false,
    hasGamxMasters: chartData?.some((d: any) => d.gamxMasters !== null) || false,
    hasGamxSm: chartData?.some((d: any) => d.gamxSm !== null) || false,
    hasGamxJm: chartData?.some((d: any) => d.gamxJm !== null) || false,
  }), [chartData]);

  // 3. Sorting & Pagination Logic
  const getSortableValue = (result: any, key: string): any => {
    switch (key) {
      case 'date': return new Date(result.date).getTime();
      case 'meet_name': return result.meet_name?.toLowerCase() || '';
      case 'level': return result.meets?.Level?.toLowerCase() || '';
      case 'weight_class': {
        const weightMatch = result.weight_class?.toString().match(/(\d+)/);
        return weightMatch ? parseInt(weightMatch[1]) : 0;
      }
      case 'body_weight_kg': return parseFloat(result.body_weight_kg) || 0;
      case 'best_snatch': return parseInt(result.best_snatch) || 0;
      case 'best_cj': return parseInt(result.best_cj) || 0;
      case 'total': return parseInt(result.total) || 0;
      case 'q_youth': return parseFloat(result.q_youth) || 0;
      case 'qpoints': return parseFloat(result.qpoints) || 0;
      case 'q_masters': return parseFloat(result.q_masters) || 0;
      case 'best_q_score': return Math.max(parseFloat(result.qpoints) || 0, parseFloat(result.q_youth) || 0, parseFloat(result.q_masters) || 0);
      case 'gamx_total': return parseFloat(result.gamx_total) || 0;
      case 'gamx_s': return parseFloat(result.gamx_s) || 0;
      case 'gamx_j': return parseFloat(result.gamx_j) || 0;
      case 'gamx_u': return parseFloat(result.gamx_u) || 0;
      case 'gamx_a': return parseFloat(result.gamx_a) || 0;
      case 'gamx_masters': return parseFloat(result.gamx_masters) || 0;
      case 'gamx_sm': return parseFloat(result.gamx_sm) || 0;
      case 'gamx_jm': return parseFloat(result.gamx_jm) || 0;
      case 'best_gamx_score':
        return Math.max(
          parseFloat(result.gamx_total) || 0,
          parseFloat(result.gamx_s) || 0,
          parseFloat(result.gamx_j) || 0,
          parseFloat(result.gamx_u) || 0,
          parseFloat(result.gamx_a) || 0,
          parseFloat(result.gamx_masters) || 0,
          parseFloat(result.gamx_sm) || 0,
          parseFloat(result.gamx_jm) || 0
        );
      default: return '';
    }
  };

  const { displayResults, totalPages } = useMemo(() => {
    let sorted = [...results];
    if (sortConfig.key) {
      sorted.sort((a, b) => {
        const aVal = getSortableValue(a, sortConfig.key!);
        const bVal = getSortableValue(b, sortConfig.key!);
        if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
        if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
        return 0;
      });
    }
    const startIndex = (currentPage - 1) * 20;
    return {
      displayResults: sorted.slice(startIndex, startIndex + 20),
      totalPages: Math.ceil(sorted.length / 20)
    };
  }, [currentPage, results, sortConfig]);

  // --- ISSUE REPORTING CONTEXT & PUBLIC RECORD ANNOTATIONS ---
  const pageDataSource = isOwlcmsMode ? 'owlcms' : forceIwfMode ? 'iwf' : 'usaw';
  const canonicalPageEntityId = useMemo(() => {
    if (isOwlcmsMode) return String(id).replace(/^owlcms-/i, '');
    if (forceIwfMode) return String(id).replace(/^iwf-/i, '');
    if (/^(?:\d+|u-\d+)$/i.test(String(id))) {
      return String(id);
    }
    const membershipNumber =
      athlete?.membership_number ?? athleteData?.membership_number;
    if (
      membershipNumber !== null &&
      membershipNumber !== undefined &&
      String(membershipNumber).trim() !== ''
    ) {
      return String(membershipNumber);
    }
    const lifterId = athleteData?.lifter_id ?? athlete?.lifter_id;
    if (lifterId !== null && lifterId !== undefined && String(lifterId).trim() !== '') {
      return `u-${lifterId}`;
    }
    return String(id);
  }, [
    isOwlcmsMode,
    forceIwfMode,
    id,
    athlete?.membership_number,
    athlete?.lifter_id,
    athleteData?.membership_number,
    athleteData?.lifter_id,
  ]);

  const reportingPageContext = useMemo(() => {
    if (!athlete) return null;
    const pageUrl = isOwlcmsMode
      ? `/athlete/owlcms/${canonicalPageEntityId}`
      : forceIwfMode
        ? `/athlete/iwf/${canonicalPageEntityId}`
        : `/athlete/${canonicalPageEntityId}`;
    return {
      page_data_source: pageDataSource,
      page_entity_type: 'athlete' as const,
      page_entity_id: canonicalPageEntityId,
      page_url: pageUrl,
      page_title: athlete.displayName || athlete.athlete_name || `Athlete ${canonicalPageEntityId}`,
      primary_lifter_id:
        pageDataSource === 'usaw'
          ? athleteData?.lifter_id ?? athlete.lifter_id ?? null
          : null,
      primary_membership_number:
        pageDataSource === 'usaw' ? athlete.membership_number ?? null : null,
    };
  }, [
    athlete,
    athleteData?.lifter_id,
    isOwlcmsMode,
    forceIwfMode,
    canonicalPageEntityId,
    pageDataSource,
  ]);

  useRegisterReportingPage(reportingPageContext);

  const annotationPageEntities = useMemo(() => {
    if (!athlete) return [];
    const list: Array<{ data_source: string; entity_type: 'athlete'; entity_id: string }> = [
      { data_source: pageDataSource, entity_type: 'athlete', entity_id: canonicalPageEntityId },
    ];
    if (athleteData?.lifter_id) {
      list.push({ data_source: 'usaw', entity_type: 'athlete', entity_id: String(athleteData.lifter_id) });
    }
    if (athlete.membership_number) {
      list.push({ data_source: 'usaw', entity_type: 'athlete', entity_id: String(athlete.membership_number) });
    }
    if (athlete.linked_iwf_id) {
      list.push({ data_source: 'iwf', entity_type: 'athlete', entity_id: String(athlete.linked_iwf_id) });
    }
    if (athlete.linked_owlcms_id) {
      list.push({ data_source: 'owlcms', entity_type: 'athlete', entity_id: String(athlete.linked_owlcms_id) });
    }
    return list;
  }, [athlete, athleteData?.lifter_id, pageDataSource, canonicalPageEntityId]);

  const annotationResultEntities = useMemo(() => {
    if (!results.length) return [];
    const grouped = new Map<string, string[]>();
    for (const r of results) {
      const ds = normalizeDataSource(r._source || pageDataSource);
      const rid = r.result_id ?? r.db_result_id ?? r.id;
      if (rid === null || rid === undefined || String(rid).trim() === '') continue;
      const arr = grouped.get(ds) || [];
      arr.push(String(rid));
      grouped.set(ds, arr);
    }
    return Array.from(grouped.entries()).map(([data_source, entity_ids]) => ({
      data_source,
      entity_ids,
    }));
  }, [results, pageDataSource]);

  const { pageBanners, resultBadges } = useAthleteAnnotations(
    annotationPageEntities,
    annotationResultEntities
  );

  // 1. DISAMBIGUATION PATH: Catch multiple matches immediately
  if (athleteData?.isAmbiguous) {
    return <DisambiguationUI name={id.replace(/-/g, ' ')} candidates={athleteData.candidates} />;
  }

  // 2. Final Fallback: Error or Invalid Data
  if (error || (athleteData === null && !isLoading)) return (
    <div className="max-w-7xl mx-auto px-4 py-12">
      <div className="card-results p-12 text-center">
        <h2 className="text-2xl font-bold text-red-500 mb-4">Profile Unavailable</h2>
        <p className="text-app-muted mb-6">We could not load this athlete profile. This may be due to a record naming mismatch or a temporary database connection issue.</p>
        <button onClick={() => window.location.reload()} className="btn-primary">Try Again</button>
      </div>
    </div>
  );

  // Data Readiness Guard: If data is arriving but the mapping isn't complete, show base skeleton
  if (isLoading || !athlete || !athleteData) return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="space-y-8">
        <HeaderSkeleton />
        <ChartsSkeleton />
        <BestsSkeleton />
        <ResultsSkeleton />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-app-gradient">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="space-y-8 animate-in fade-in duration-500">
          {/* STEP 1: HEADER & BESTS */}
          {renderStep >= 1 ? (
            <>
              <AthleteHeader 
                athlete={athlete} 
                recentInfo={recentInfo} 
                results={results}
                iwfProfiles={athlete.iwf_profiles || []}
                iwfResults={results.filter((r: any) => r._source === 'IWF')} 
                showIwfResults={showIwfResults} 
                setShowIwfResults={setShowIwfResults} 
                forceIwfMode={forceIwfMode}
                forceOwlcmsMode={isOwlcmsMode}
                currentIwfId={id}
                currentOwlcmsId={id}
                linkedOwlcmsId={athlete.linked_owlcms_id}
                owlcmsResults={athlete.owlcms_results || []}
                showOwlcmsResults={showOwlcmsResults}
                setShowOwlcmsResults={setShowOwlcmsResults}
                showUsawResults={showUsawResults}
                setShowUsawResults={setShowUsawResults}
                pageDataSource={pageDataSource}
                pageEntityId={canonicalPageEntityId}
              />
              <PublicAnnotationBanner banners={pageBanners} />
              <AthleteBests personalBests={personalBests} />
            </>
          ) : (
            <>
              <HeaderSkeleton />
              <BestsSkeleton />
            </>
          )}
          
          {/* STEP 2: CHARTS (HEAVY RE-RENDER) */}
          {renderStep >= 2 ? (
            <AthleteCharts 
              chartData={chartData} 
              athlete={athlete} 
              legendFlags={legendFlags} 
            />
          ) : (
            <ChartsSkeleton />
          )}

          {/* STEP 3: RESULTS TABLE (THE HYDRATION TAX) */}
          {renderStep >= 3 ? (
            <>
              {isElite ? (
                <AuthGuard 
                  requireAnyRole={[ROLES.ADMIN, ROLES.VIP, ROLES.USAW_NATIONAL_TEAM_COACH]} 
                  fallback={<></>}
                >
                  <AthleteCard 
                    athleteName={athlete.athlete_name} 
                    birthYear={athlete.birthYear}
                    gender={athlete.gender}
                    results={results} 
                    dataSource={pageDataSource} 
                    population_percentiles={athlete.population_percentiles}
                    historical_stats={athlete.historical_stats}
                  />
                </AuthGuard>
              ) : (
                <AthleteCard 
                  athleteName={athlete.athlete_name} 
                  birthYear={athlete.birthYear}
                  gender={athlete.gender}
                  results={results} 
                  dataSource={pageDataSource} 
                  population_percentiles={athlete.population_percentiles}
                  historical_stats={athlete.historical_stats}
                />
              )}
              <AthleteResults 
              athlete={athlete} 
              results={results}
              displayResults={displayResults}
              totalPages={totalPages}
              currentPage={currentPage}
              onPageChange={(page) => {
                setCurrentPage(page);
                document.querySelector('.results-table')?.scrollIntoView({ behavior: 'smooth' });
              }}
              sortConfig={sortConfig}
              handleSort={(key) => {
                const dir = (sortConfig.key === key && sortConfig.direction === 'asc') ? 'desc' : 'asc';
                setSortConfig({ key, direction: dir });
                setCurrentPage(1);
              }}
              showAllColumns={showAllColumns}
              setShowAllColumns={setShowAllColumns}
              isMixedResults={(new Set(results.map((r: any) => (r._source || '').toUpperCase()))).size > 1 || (forceIwfMode ? !showIwfResults : showIwfResults) || showOwlcmsResults}
              pageDataSource={pageDataSource}
              resultBadges={resultBadges}
            />
            <AthleteAchievements 
              achievements={athlete.achievements} 
              athleteName={athlete.displayName || 'Athlete'}
              results={results}
            />
            </>
          ) : (
            <ResultsSkeleton />
          )}
        </div>
      </div>
    </div>
  );
}
