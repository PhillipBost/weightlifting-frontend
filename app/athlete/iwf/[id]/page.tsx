import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect, redirect } from 'next/navigation';
import AthleteSkeleton from '../../[id]/components/AthleteSkeleton';
import { AthleteProfileWrapper } from '../../[id]/components/AthleteProfileWrapper';
import { getCachedAthleteData } from '@/lib/athletes/getAthleteData';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;

  try {
    const result = await getCachedAthleteData(`iwf-${id}`);
    if (result.status === 'ok' && result.data) {
      const name = result.data.iwf_athlete_name || result.data.athlete_name || `Athlete IWF-${id}`;
      return { title: `${name} | IWF` };
    }
  } catch (err) {
    console.error("IWF Metadata fetch error:", err);
  }

  return { title: "International Athlete | IWF" };
}

/**
 * PRODUCTION IWF ATHLETE PAGE (v7.0)
 * -----------------------------------
 * High-performance App Shell architecture with server-side pre-fetching.
 * Optimized for international performance and cross-link discovery.
 */
export default async function IWFAthletePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const result = await getCachedAthleteData(`iwf-${id}`);

  if (result.status === 'redirect') {
    if (result.httpStatus === 308) {
      permanentRedirect(result.location);
    }
    redirect(result.location);
  }

  if (result.status === 'not_found' || result.status === 'bad_request') {
    notFound();
  }

  const initialData = result.data;

  return (
    <div className="min-h-screen bg-app-gradient">
      <Suspense fallback={<AthleteSkeleton />}>
        {/* Unified Orchestrator handles IWF logic natively */}
        <AthleteProfileWrapper id={`iwf-${id}`} initialData={initialData} forceIwfMode={true} />
      </Suspense>
    </div>
  );
}
