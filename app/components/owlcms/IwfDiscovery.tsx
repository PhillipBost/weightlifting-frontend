'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { canImport, easternYear, readDiscovery, revisions, statuses, type Discovery, type Finding } from '@/lib/admin/iwfDiscovery';
import { pollAdminScriptRun, type AdminScriptRunRecord } from '@/lib/admin/pollAdminScriptRun';
import { endpoint, meetLink, SourceLink } from './LatestIwfCompetition';

const field = 'rounded-lg border border-app-primary dark:border-slate-700 bg-app-primary dark:bg-slate-950 px-3 py-2 text-sm text-app-primary dark:text-white';
const button = 'rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:hover:bg-emerald-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondary = 'text-sky-800 dark:text-sky-300 underline underline-offset-2 disabled:opacity-50';
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
const pageSize = 20;

type Scan = { id: number; data: Discovery };
type Submit = (index: number, simulate: boolean) => void;

function Results({ scan, busy, submit, imported }: {
  scan: Scan; busy: boolean; submit: Submit; imported: string[];
}) {
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [review, setReview] = useState<number>();
  const data = scan.data;
  const term = query.trim().toLowerCase();
  const matches = data.findings.map((finding, index) => ({ finding, index }))
    .filter(({ finding: f }) => (!filter || f.status === filter) &&
      [f.competition_name, f.competition_date, f.iwf_event_id].some(v => v?.toLowerCase().includes(term)));
  const pages = Math.ceil(matches.length / pageSize);
  const counts = Object.entries(statuses) as [Finding['status'], string][];

  return <div className="space-y-4 text-sm">
    <p className="text-app-secondary dark:text-slate-300">Discovery #{scan.id} · {data.from_year}–{data.to_year} · {eastern.format(new Date(data.discovered_at))}</p>
    {(!data.coverage_complete || data.source_errors.length > 0) && (
      <div role="alert" className="rounded-lg border border-amber-600/50 bg-amber-50 dark:bg-amber-950/40 p-3 text-amber-900 dark:text-amber-200">
        <strong>Incomplete coverage.</strong> Counts reflect only the sources checked successfully.
        {data.source_errors.length > 0 && <details>
          <summary className="cursor-pointer">Source errors ({data.source_errors.length})</summary>
          <ul className="max-h-44 overflow-auto break-words">{data.source_errors.map((error, i) =>
            <li key={i}><SourceLink url={error.source_url}>Source</SourceLink> {error.message}</li>)}</ul>
        </details>}
      </div>
    )}
    {imported.length > 0 && <p className="text-amber-900 dark:text-amber-200">These findings predate a live import. Run discovery again to update the counts and revision evidence.</p>}
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
      {[['', 'All findings'], ...counts].map(([key, label]) =>
        <button key={key} aria-pressed={filter === key}
          onClick={() => { setFilter(key); setPage(0); setReview(undefined); }}
          className={'rounded-lg border p-3 text-left ' + (filter === key ? 'bg-emerald-50 dark:bg-emerald-950 border-emerald-500' : 'bg-app-primary dark:bg-slate-950 border-app-primary dark:border-slate-700 hover:border-[color:var(--border-hover)] dark:hover:border-slate-400')}>
          <span className="block text-xl font-semibold">{key ? data.summary[key as Finding['status']] : data.findings.length}</span>
          {label}
        </button>)}
    </div>
    <input className={field + ' w-full'} type="search" aria-label="Filter by competition, date or event ID"
      placeholder="Search by competition, date or event ID" value={query}
      onChange={e => { setQuery(e.target.value); setPage(0); setReview(undefined); }} />
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="text-app-secondary dark:text-slate-400"><tr>
          {['Competition and date', 'Results status', 'Revision evidence', 'Sources and match', 'Action'].map(h =>
            <th key={h} className="px-2 py-3">{h}</th>)}
        </tr></thead>
        <tbody>{matches.slice(page * pageSize, (page + 1) * pageSize).map(({ finding: f, index }) => {
          const p = f.import_parameters;
          const supported = canImport(f);
          const done = p && imported.includes(p.event_id);
          const open = review === index;
          const view = f.db_meet_id != null && <Link className={secondary} href={meetLink({ ...f, db_meet_id: f.db_meet_id })}>View competition</Link>;
          return <Fragment key={index}>
            <tr className="border-t border-app-primary dark:border-slate-700 align-top [&>td]:p-2">
              <td className="min-w-44 max-w-xs"><strong>{f.competition_name}</strong>
                <div className="mt-1 text-app-secondary dark:text-slate-400">{f.competition_date || 'Date unavailable'}{f.iwf_event_id && ' · Event #' + f.iwf_event_id}</div>
              </td>
              <td>{statuses[f.status]}</td>
              <td>{revisions[f.revision_status]}</td>
              <td className="min-w-36 space-y-1">
                <SourceLink url={f.source_url}>Official source</SourceLink>
                {f.status !== 'previously_imported' && view && <div>{view}</div>}
                {f.publications.length > 0 && <details>
                  <summary className="cursor-pointer text-sky-800 dark:text-sky-300">Publications ({f.publications.length})</summary>
                  {f.publications.map((pub, i) => <div key={i} className="mt-2 max-w-xs break-words">
                    <SourceLink url={pub.source_url}>{pub.title || pub.type} {pub.version}</SourceLink>
                  </div>)}
                </details>}
              </td>
              <td className="min-w-32">
                {done ? 'Imported since scan' : f.status === 'previously_imported' && view ? view :
                  f.status === 'start_list_only' ? <SourceLink url={f.publications.find(pub => pub.type === 'start_list')?.source_url || f.source_url}>View publication</SourceLink> :
                  <button className={secondary} aria-expanded={open} onClick={() => setReview(open ? undefined : index)}>
                    {open ? 'Close review' : !supported ? 'Inspect sources' : f.status === 'revised_results' ? 'Review and reimport' : 'Review and import'}
                  </button>}
              </td>
            </tr>
            {open && !done && <tr><td colSpan={5} className="bg-app-primary dark:bg-slate-950 p-4 space-y-2">
              <p className="text-app-secondary dark:text-slate-300">Discovered {eastern.format(new Date(f.discovered_at))} · {statuses[f.status]}</p>
              {f.reason === 'conflicting_identity_or_sources' && <p>The competition identity, dates or published results conflict. Compare the sources before importing.</p>}
              {f.reason === 'missing_identity_date_or_results' && <p>The event identifier, competition date or published results could not be verified.</p>}
              {supported && p ? <>
                <p>Event #{p.event_id} · {p.date} · <SourceLink url={p.url}>Review official results</SourceLink></p>
                <p>{p.force ? 'Forced reimport updates existing scorecards. Review removed scorecards separately because they will not be deleted.' :
                  'A live import writes competition results to the archive. Simulation leaves the archive unchanged.'}</p>
                <div className="flex flex-wrap gap-4">
                  <button className={secondary} disabled={busy} onClick={() => submit(index, true)}>Simulate import</button>
                  <button className={button} disabled={busy} onClick={() => submit(index, false)}>{p.force ? 'Force reimport…' : 'Import results…'}</button>
                </div>
              </> : <p>Direct import unavailable. Check the official source and publications for this competition.</p>}
            </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
    </div>
    {!matches.length && <p>{data.findings.length ? 'No findings match these filters.' : 'No findings returned by the checked sources.'}</p>}
    {pages > 1 && <div className="flex items-center gap-4">
      <button className={secondary} disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      Page {page + 1} of {pages}
      <button className={secondary} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </div>;
}

export function IwfDiscovery({ refreshCoverage }: { refreshCoverage: () => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [resume, setResume] = useState('');
  const [scan, setScan] = useState<Scan>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [logs, setLogs] = useState('');
  const [imported, setImported] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const progress = useRef<HTMLDivElement>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function execute(body?: Record<string, unknown>) {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    setBusy(true);
    if (body?.script_key === 'iwf_results_discovery') setScan(undefined);
    setError('');
    setLogs('');
    setMessage(body ? 'Submitting job…' : 'Checking run…');
    progress.current?.scrollIntoView({ block: 'nearest' });
    try {
      const response = await fetch(body ? endpoint : endpoint + '?runId=' + encodeURIComponent(resume), {
        signal: abort.signal, cache: 'no-store',
        ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      });
      const result = await response.json();
      if (!response.ok || !result.success || !result.run) throw new Error(result.error || 'Could not load IWF job.');
      const initial: AdminScriptRunRecord = result.run;
      setResume(String(initial.id));
      const discovery = initial.script_key === 'iwf_results_discovery';
      if (discovery) setScan(undefined);
      const dry = initial.args_json?.includes('--dry-run');
      const operation = discovery ? 'Discovery' : dry ? 'Simulation' : 'Import';
      const label = operation + ' #' + initial.id;
      const run = await pollAdminScriptRun({
        endpoint, runId: initial.id, initialRun: initial, intervalMs: 4000,
        signal: abort.signal,
        onUpdate: row => {
          setMessage(label + ' · ' + row.status.toLowerCase().replaceAll('_', ' '));
          setLogs(row.console_logs || '');
        },
      });
      if (run.status !== 'SUCCESS') throw new Error(label + ' ' + run.status.toLowerCase() + '. ' + (run.error_message || ''));
      if (discovery) {
        setScan({ id: run.id, data: readDiscovery(run.summary_json) });
        setImported([]);
        setMessage('');
      } else if (dry) {
        setMessage(label + ' complete. No results written.');
      } else {
        const args = run.args_json || [];
        const position = args.indexOf('--event-id');
        if (position >= 0) setImported(prev => [...prev, args[position + 1]]);
        refreshCoverage();
        setMessage(label + ' succeeded. Refreshing archive coverage.');
        const refresh = await fetch('/api/revalidate', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: '/archive' }),
        }).catch(() => null);
        setMessage(label + ' succeeded.' + (refresh?.ok ? '' : ' Use Refresh Competition Archive to retry the archive refresh.'));
      }
    } catch (err) {
      if (!abort.signal.aborted) {
        setMessage('');
        const text = err instanceof Error ? err.message : 'IWF operation failed.';
        setError(text.includes('Timed out') ? text + ' The job may still be running. Load the run to check before submitting again.' : text);
      }
    } finally {
      controller.current = null;
      setBusy(false);
    }
  }

  const submit: Submit = (index, simulate) => {
    const f = scan?.data.findings[index];
    const p = f?.import_parameters;
    if (!f || !p || !canImport(f)) return;
    if (!simulate && !window.confirm([
      p.force ? 'Force a live reimport?' : 'Import live results?',
      f.competition_name, 'Event #' + p.event_id + ' · ' + p.date,
      p.force ? 'This will update existing scorecards. Removed scorecards require separate review.' :
        'This will write results to the competition archive.',
    ].join('\n'))) return;
    void execute({ script_key: 'iwf_scraper', runId: scan?.id, index, simulate,
      ...(!simulate && { confirmEvent: p.event_id, confirmForce: p.force }) });
  };

  return <section className="rounded-xl border border-app-primary dark:border-slate-700 bg-app-secondary dark:bg-slate-900 p-4 text-app-primary dark:text-slate-100 space-y-4">
    <div>
      <h3 className="font-semibold">Find available IWF results</h3>
      <p className="text-sm text-app-secondary dark:text-slate-400">Compare official publications with imported results. Leave both years blank to check 1998–{easternYear()}. Discovery does not import results.</p>
    </div>
    <div className="flex flex-wrap items-end justify-between gap-4">
      <form className="flex flex-wrap items-end gap-3 text-xs" onSubmit={e => {
        e.preventDefault();
        void execute({ script_key: 'iwf_results_discovery', ...(from || to ? { from: Number(from), to: Number(to) } : {}) });
      }}>
        <label>From year<input type="number" className={field + ' block mt-1 w-28'} min={1998} max={easternYear()} required={!!to}
          placeholder="1998" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>Through year<input type="number" className={field + ' block mt-1 w-28'} min={Number(from) || 1998} max={easternYear()} required={!!from}
          placeholder={String(easternYear())} value={to} onChange={e => setTo(e.target.value)} /></label>
        <button disabled={busy} className={button}>Check for IWF results</button>
      </form>
      <form className="flex items-end gap-3 text-xs" onSubmit={e => { e.preventDefault(); void execute(); }}>
        <label>IWF job number<input required type="number" min="1" className={field + ' block mt-1 w-32'} value={resume} onChange={e => setResume(e.target.value)} /></label>
        <button disabled={busy} className={secondary + ' py-2'}>Load run</button>
      </form>
    </div>
    <div ref={progress} role="status" className="text-sm text-emerald-800 dark:text-emerald-300">
      {message}
      {busy && <span className="block text-app-secondary dark:text-slate-400">Keep the job number to resume monitoring later.</span>}
    </div>
    {error && <p role="alert" className="text-rose-800 dark:text-rose-300 break-words">{error}</p>}
    {logs && <details><summary className="text-sm cursor-pointer">Import output</summary>
      <pre className="bg-app-primary text-app-primary dark:bg-slate-950 dark:text-slate-200 rounded-lg p-3 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{logs}</pre></details>}
    {scan && <Results key={scan.id} scan={scan} busy={busy} submit={submit} imported={imported} />}
  </section>;
}
