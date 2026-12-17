'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Competition } from '@/lib/admin/iwfDiscovery';

export const endpoint = '/api/admin/iwf-discovery';

export function meetLink(meet: Pick<Competition, 'iwf_event_id' | 'db_meet_id'>) {
  return '/meet/iwf/' + encodeURIComponent(meet.iwf_event_id || String(meet.db_meet_id));
}

export function SourceLink({ url, children }: { url?: string | null; children: React.ReactNode }) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return <a className="text-sky-800 dark:text-sky-300 underline underline-offset-2" target="_blank" rel="noopener noreferrer" href={url}>{children} ↗</a>;
}

export function LatestIwfCompetition({ compact = false, refresh = 0 }) {
  const [meet, setMeet] = useState<Competition | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setMeet(undefined);
    fetch(endpoint, { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok || !data.success || data.competition === undefined) throw new Error();
        if (!controller.signal.aborted) setMeet(data.competition);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [refresh]);

  const status = failed ? 'IWF archive coverage unavailable' :
    meet === undefined ? 'Checking IWF archive…' : meet === null ? 'No IWF competitions with results' : null;
  if (compact) return (
    <span className="text-xs text-app-secondary">
      {status ?? ('Latest IWF competition: ' + meet?.competition_date)}
    </span>
  );
  return (
    <div className="text-sm space-y-1" aria-live="polite">
      <h3 className="text-xs font-semibold text-app-secondary dark:text-slate-400">Latest IWF competition with imported results</h3>
      {status || (meet && <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <time className="font-mono text-emerald-800 dark:text-emerald-300">{meet.competition_date}</time>
        <strong>{meet.competition_name || 'Competition name unavailable'}</strong>
        {meet.iwf_event_id && <span>Event #{meet.iwf_event_id}</span>}
        <Link className="text-sky-800 dark:text-sky-300 underline" href={meetLink(meet)}>View competition</Link>
        <SourceLink url={meet.source_url}>Official results</SourceLink>
      </div>)}
    </div>
  );
}
