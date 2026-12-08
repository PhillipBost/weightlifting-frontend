'use client';

import { useMemo } from 'react';
import useSWR from 'swr';
import type { AnnotationsPayload } from '@/lib/reporting/types';

const EMPTY_ANNOTATIONS: AnnotationsPayload = {
  pageBanners: [],
  resultBadges: {},
};

const getFetcher = async (url: string): Promise<AnnotationsPayload> => {
  const res = await fetch(url);
  if (!res.ok) return EMPTY_ANNOTATIONS;
  const data = await res.json();
  if (!data?.success) return EMPTY_ANNOTATIONS;
  return {
    pageBanners: data.pageBanners || [],
    resultBadges: data.resultBadges || {},
  };
};

/**
 * Meet-page public annotations hook.
 * Uses a single cacheable GET request leveraging idx_public_record_annotations_active_entity
 * and idx_public_record_annotations_active_parent (zero result_ids in URL).
 */
export function useMeetAnnotations(
  dataSource: string | null,
  meetId: string | null
) {
  const key =
    dataSource && meetId
      ? `/api/annotations?data_source=${encodeURIComponent(
          dataSource.toLowerCase()
        )}&entity_type=meet&entity_id=${encodeURIComponent(meetId)}`
      : null;

  const { data, isLoading, mutate } = useSWR<AnnotationsPayload>(
    key,
    getFetcher,
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
    }
  );

  return {
    pageBanners: data?.pageBanners ?? EMPTY_ANNOTATIONS.pageBanners,
    resultBadges: data?.resultBadges ?? EMPTY_ANNOTATIONS.resultBadges,
    isLoading,
    mutate,
  };
}

export interface AthleteAnnotationPageEntity {
  data_source: string;
  entity_type: 'athlete' | 'meet';
  entity_id: string;
}

export interface AthleteAnnotationResultGroup {
  data_source: string;
  entity_ids: string[];
}

/**
 * Multi-source Athlete-page public annotations hook.
 * Uses POST /api/annotations so arbitrary career result counts and linked
 * cross-federation athlete IDs never hit URL length limits.
 */
export function useAthleteAnnotations(
  pageEntities: AthleteAnnotationPageEntity[],
  resultEntities: AthleteAnnotationResultGroup[]
) {
  const serializedKey = useMemo(() => {
    const cleanPage = pageEntities
      .filter((e) => e.data_source && e.entity_id)
      .map((e) => `${e.data_source.toLowerCase()}:${e.entity_type}:${e.entity_id}`)
      .sort();

    const cleanResults = resultEntities
      .filter((g) => g.data_source && g.entity_ids.length > 0)
      .map((g) => {
        const uniq = Array.from(new Set(g.entity_ids.filter(Boolean))).sort();
        return `${g.data_source.toLowerCase()}=${uniq.join(',')}`;
      })
      .sort();

    if (cleanPage.length === 0 && cleanResults.length === 0) return null;
    return `athlete-annotations|${cleanPage.join('|')}|${cleanResults.join('|')}`;
  }, [pageEntities, resultEntities]);

  const { data, isLoading, mutate } = useSWR<AnnotationsPayload>(
    serializedKey,
    async () => {
      const res = await fetch('/api/annotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageEntities, resultEntities }),
      });
      if (!res.ok) return EMPTY_ANNOTATIONS;
      const json = await res.json();
      if (!json?.success) return EMPTY_ANNOTATIONS;
      return {
        pageBanners: json.pageBanners || [],
        resultBadges: json.resultBadges || {},
      };
    },
    {
      revalidateOnFocus: false,
      dedupingInterval: 30000,
    }
  );

  return {
    pageBanners: data?.pageBanners ?? EMPTY_ANNOTATIONS.pageBanners,
    resultBadges: data?.resultBadges ?? EMPTY_ANNOTATIONS.resultBadges,
    isLoading,
    mutate,
  };
}
