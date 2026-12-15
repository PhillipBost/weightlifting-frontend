import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect, redirect } from 'next/navigation';
import AthleteSkeleton from './components/AthleteSkeleton';
import { AthleteProfileWrapper } from './components/AthleteProfileWrapper';
import { getCachedAthleteData } from '@/lib/athletes/getAthleteData';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;

  try {
    const result = await getCachedAthleteData(id);
    if (result.status === 'ok' && result.data && !result.data.isAmbiguous) {
      const name = result.data.usaw_athlete_name || result.data.athlete_name || `Athlete ${id}`;
      return { title: `${name} | USAW` };
    }
  } catch (err) {
    console.error("Metadata fetch error:", err);
  }

  return { title: "Athlete Profile | USAW" };
}

/**
 * PRODUCTION USAW ATHLETE PAGE (v7.0)
 * -----------------------------------
 * High-performance App Shell architecture with server-side pre-fetching.
 * Enforces zero-shift hydration and top-to-bottom loading order.
 */
export default async function AthletePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const result = await getCachedAthleteData(id);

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
        {/* Unified Orchestrator for stable, shift-free loading */}
        <AthleteProfileWrapper id={id} initialData={initialData} />
      </Suspense>
    </div>
  );
}
