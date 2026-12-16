import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect, redirect } from 'next/navigation';
import AthleteSkeleton from '../../[id]/components/AthleteSkeleton';
import { AthleteProfileWrapper } from '../../[id]/components/AthleteProfileWrapper';
import { getCachedAthleteData } from '@/lib/athletes/getAthleteData';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;

  try {
    const result = await getCachedAthleteData(`owlcms-${id}`);
    if (result.status === 'ok' && result.data) {
      const name = result.data.owlcms_athlete_name || result.data.athlete_name || `Athlete owlcms-${id}`;
      return { title: `${name} | owlcms` };
    }
  } catch (err) {
    console.error("owlcms Metadata fetch error:", err);
  }

  return { title: "Competitor | owlcms" };
}

/**
 * PRODUCTION OWLCMS ATHLETE PAGE
 * -----------------------------------
 * High-performance App Shell architecture with server-side pre-fetching.
 * Mirrors existing /athlete/iwf/[id] boilerplate with full AthleteProfileWrapper integration.
 */
export default async function OwlcmsAthletePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const result = await getCachedAthleteData(`owlcms-${id}`);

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
        {/* Unified Orchestrator handles owlcms logic natively */}
        <AthleteProfileWrapper id={`owlcms-${id}`} initialData={initialData} forceOwlcmsMode={true} />
      </Suspense>
    </div>
  );
}
