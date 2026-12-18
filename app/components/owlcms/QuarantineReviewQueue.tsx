'use client';

import { useEffect, useRef, useState } from 'react';

type Review = {
  requestId: string; requestKind: 'revision' | 'exact_duplicate'; status: string;
  fileName: string; explanation: string; submitterName: string; submitterEmail: string;
  createdAt: string; parentMeetId: number; decisionNotes?: string; appliedVersion?: number;
  createdMeetId?: number; archivePath?: string; parent: { meet_name: string; start_date: string; revision_version: number };
};
type Candidate = { resultId: number; lifterId: number; athleteName: string; category: string; total: number };
type Change = { from: unknown; to: unknown };
type Entry = {
  athleteName: string; category?: string; total?: number; birthYear?: number; gender?: string;
  proposedKey: string; candidateResults?: Candidate[]; fields?: Record<string, Change>;
  changes?: Record<string, Change>; resultCategoryBackfill?: Change;
  totalInconsistentWithAttempts?: boolean; resultFields?: Record<string, unknown>;
  proposedResultFields?: Record<string, unknown>;
};
const buckets = {
  metadataBackfills: 'Missing profile and category details',
  resultCorrections: 'Result corrections',
  addedAthletes: 'Additional athletes',
  ambiguousMatches: 'Athletes with multiple possible matches',
  omissions: 'Existing results without a confirmed match (kept)'
};
type Preview = Record<keyof typeof buckets, Entry[]> & {
  parentVersion: number; fileHash: string; previewDigest: string;
};
type Choice = { mode: 'skip' } | { mode: 'map_result'; resultId: number } | { mode: 'map_lifter'; lifterId: number };
const control = 'max-w-full rounded-lg border border-app-primary bg-app-primary px-3 py-2 text-sm text-app-primary disabled:opacity-50';
const primary = 'rounded-lg bg-indigo-700 px-3 py-2 font-semibold text-white disabled:opacity-50';
const statuses = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', rolled_back: 'Rolled back', all: 'All' };

async function api(path: string, body?: object) {
  const response = await fetch('/api/owlcms/pending' + path, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'Could not load review.'), { code: data.code });
  return data;
}

function ProfilePicker({ entry, select }: { entry: Entry; select: (choice: Choice | undefined) => void }) {
  const [query, setQuery] = useState(entry.athleteName);
  const [profiles, setProfiles] = useState<{ lifter_id: number; athlete_name: string; birth_year: number; club_name: string }[]>([]);
  const [message, setMessage] = useState('');
  return <div className="mt-2 flex flex-wrap gap-2">
    <input aria-label="Athlete name" className={control} value={query} onChange={e => setQuery(e.target.value)} />
    <button className={control} disabled={query.trim().length < 2} onClick={async () => {
      try {
        const data = await api('?athlete=' + encodeURIComponent(query.trim()));
        if (profiles.map(p => p.lifter_id).join() !== data.athletes.map((p: { lifter_id: number }) => p.lifter_id).join()) select(undefined);
        setProfiles(data.athletes);
        setMessage(data.athletes.length ? '' : 'No matching profiles found.');
      } catch { setMessage('Profile search failed. Try again.'); }
    }}>Search profiles</button>
    <select key={profiles.map(p => p.lifter_id).join()} className={control} aria-label={'Profile for ' + entry.athleteName}
      onChange={e => select(!e.target.value ? undefined : e.target.value === 'skip' ? { mode: 'skip' } :
        { mode: 'map_lifter', lifterId: Number(e.target.value) })}>
      <option value="">Select a profile or skip</option><option value="skip">Skip</option>
      {profiles.map(p => <option key={p.lifter_id} value={p.lifter_id}>
        {[p.athlete_name, p.birth_year, p.club_name, '#' + p.lifter_id].filter(Boolean).join(' / ')}
      </option>)}
    </select>
    <p role="status">{message}</p>
  </div>;
}

function display(value: unknown) {
  return value == null ? 'Empty' : String(value);
}

function Comparison({ row, done }: { row: Review; done: (message: string) => void }) {
  const [preview, setPreview] = useState<Preview>();
  const [choices, setChoices] = useState<Record<string, Choice | undefined>>({});
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = useRef('');
  const [metadata, setMetadata] = useState(true);
  const [corrections, setCorrections] = useState(true);
  const [add, setAdd] = useState(false);
  const ready = preview && preview.ambiguousMatches.every(a => choices[a.proposedKey]) &&
    (!add || preview.addedAthletes.every(a => choices[a.proposedKey]));
  const applicable = preview && (
    (metadata && preview.metadataBackfills.length > 0) ||
    (corrections && (preview.resultCorrections.length > 0 || preview.ambiguousMatches.some(a => choices[a.proposedKey]?.mode === 'map_result'))) ||
    (add && preview.addedAthletes.some(a => choices[a.proposedKey]?.mode === 'map_lifter'))
  );
  async function run(action: string, message?: string) {
    if (message && !window.confirm(message)) return;
    setBusy(true);
    setError('');
    try {
      const base = { requestId: row.requestId, parentMeetId: row.parentMeetId };
      if (action === 'preview') {
        setPreview(undefined);
        setChoices({});
        setPreview(await api('/preview', base));
        key.current = crypto.randomUUID();
        return;
      }
      const result = await api('/action', {
        ...base, action, decisionNotes: notes,
        ...(['accept_enrich', 'accept_upload'].includes(action) && preview && {
          expectedParentVersion: preview.parentVersion, expectedFileHash: preview.fileHash,
          previewDigest: preview.previewDigest, idempotencyKey: key.current, resolutions: choices,
          options: { applyMetadataBackfills: metadata, applyResultCorrections: corrections, applyAddedAthletes: add }
        })
      });
      if (action === 'repair_storage' || result.created_meet_id) {
        done(result.storageSyncPending ? 'Approval recorded. Retry archive synchronization from Approved requests.' :
          action === 'repair_storage' ? 'Archive synchronized.' : 'Published separate competition #' + result.created_meet_id + '.');
        return;
      }
      done((action === 'rollback' ? 'Revision rolled back.' : action.startsWith('reject') ? 'Request rejected.' :
        'Approved. Profiles updated: ' + result.lifters_updated + '. Results updated: ' + result.results_updated +
        '. Results added: ' + result.results_inserted + '.') +
        (result.storageSyncPending ? ' Archive synchronization is pending. Check storage before retrying.' : ''));
    } catch (e) {
      if ((e as { code?: string }).code === 'STALE_PREVIEW') setPreview(undefined);
      setError(e instanceof Error ? e.message : 'Review failed.');
    } finally { setBusy(false); }
  }
  const latest = Boolean(row.createdMeetId) || row.appliedVersion === row.parent.revision_version;
  if (row.status !== 'pending' && row.status !== 'approved') return null;
  return <fieldset disabled={busy} className="min-w-0 space-y-3">
    {row.status === 'pending' && <>
      <button className={control} onClick={() => run('preview')}>{preview ? 'Refresh comparison' : 'Compare with published results'}</button>
      {preview && <>
        <p>Published version {preview.parentVersion}. Applying corrections updates the existing competition and retains omitted results.</p>
        {(Object.keys(buckets) as (keyof typeof buckets)[]).map(bucket =>
          <details key={bucket} className="rounded-lg border border-app-primary p-3">
            <summary className="cursor-pointer font-semibold">{buckets[bucket]} ({preview[bucket].length})</summary>
            <ul className="max-h-96 divide-y divide-app-primary overflow-auto">
              {preview[bucket].map((entry, index) => {
                const changes = entry.fields || entry.changes || (entry.resultCategoryBackfill ? { category: entry.resultCategoryBackfill } : {});
                const select = (choice: Choice | undefined) => setChoices(old => ({ ...old, [entry.proposedKey]: choice }));
                return <li key={index} className="space-y-1 py-3">
                  <strong>{[entry.athleteName, entry.gender, entry.birthYear, entry.category, entry.total != null && entry.total + ' kg'].filter(Boolean).join(' / ')}</strong>
                  {entry.totalInconsistentWithAttempts && <p className="text-amber-800 dark:text-amber-300">Reported total differs from recorded attempts.</p>}
                  {Object.entries(changes).map(([name, change]) => <p key={name}>
                    {name.replaceAll('_', ' ')}: {display(change.from)} &rarr; {display(change.to)}
                  </p>)}
                  {(entry.resultFields || entry.proposedResultFields) && <p className="text-xs text-app-secondary">
                    {Object.entries(entry.resultFields || entry.proposedResultFields || {}).map(([name, value]) =>
                      name.replaceAll('_', ' ') + ': ' + display(value)).join(' / ')}
                  </p>}
                  {entry.candidateResults && <select className={control} aria-label={'Result for ' + entry.athleteName}
                    value={choices[entry.proposedKey]?.mode === 'skip' ? 'skip' : (choices[entry.proposedKey] as { resultId?: number })?.resultId ?? ''}
                    onChange={e => select(!e.target.value ? undefined : e.target.value === 'skip' ? { mode: 'skip' } :
                      { mode: 'map_result', resultId: Number(e.target.value) })}>
                    <option value="">Select a result or skip</option><option value="skip">Skip</option>
                    {entry.candidateResults.map(c => <option key={c.resultId} value={c.resultId} disabled={!corrections}>
                      {c.athleteName} / profile #{c.lifterId} / {c.category} / {c.total} kg / result #{c.resultId}
                    </option>)}
                  </select>}
                  {bucket === 'addedAthletes' && add && <ProfilePicker entry={entry} select={select} />}
                </li>;
              })}
            </ul>
          </details>)}
        <label className="block"><input type="checkbox" checked={metadata} onChange={e => setMetadata(e.target.checked)} /> Fill missing details</label>
        <label className="block"><input type="checkbox" checked={corrections} onChange={e => {
          setCorrections(e.target.checked);
          setChoices(old => Object.fromEntries(Object.entries(old).filter(([, value]) => value?.mode !== 'map_result')));
        }} /> Apply result corrections and selected matches</label>
        {preview.addedAthletes.length > 0 && <label className="block"><input type="checkbox" checked={add} onChange={e => {
          setAdd(e.target.checked);
          setChoices(old => Object.fromEntries(Object.entries(old).filter(([k]) => !preview.addedAthletes.some(a => a.proposedKey === k))));
        }} /> Add selected athletes to the competition</label>}
        {ready && !applicable && <p>No changes selected or available. Reject this request to close it without changing the published competition.</p>}
        {!ready && <p className="text-amber-800 dark:text-amber-300">Choose a match or skip each ambiguous athlete and each enabled addition above.</p>}
      </>}
    </>}
    {row.status === 'approved' && !row.archivePath &&
      <button className={control} onClick={() => run('repair_storage')}>Retry archive synchronization{row.createdMeetId ? ' and publication' : ''}</button>}
    <label className="block">{row.status === 'approved' ? 'Reason for rollback' : 'Decision notes'}
      <textarea className={control + ' mt-1 block w-full'} value={notes} onChange={e => setNotes(e.target.value)} />
    </label>
    <div className="flex flex-wrap gap-2">
      {row.status === 'approved' ? <button className={control} disabled={!latest || !notes.trim()}
        onClick={() => run('rollback', row.createdMeetId ? 'Delete the separate competition #' + row.createdMeetId + ' and its results? The original competition will be retained.' : 'Restore previous values and remove results added by this revision?')}>
        {row.createdMeetId ? 'Delete separate competition' : latest ? 'Roll back revision' : 'Undo newer revisions first'}</button> : <>
        <button className={primary} disabled={!ready || !applicable} onClick={() => run('accept_enrich', 'Apply the selected changes to the published competition and advance its version?')}>Approve selected changes</button>
        {row.requestKind === 'revision' && <button className={control} disabled={!preview}
          onClick={() => run('accept_upload', 'Import the entire file as a separate competition? The original competition stays unchanged. Comparison selections do not apply.')}>
          Publish as separate competition
        </button>}
        <button className={control} onClick={() => run('reject_delete', 'Reject this request and delete its submitted file?')}>Reject and delete file</button>
        <button className={control} onClick={() => run('reject_keep', 'Reject this request and block future uploads of this file?')}>Reject and block file</button>
      </>}
    </div>
    {busy && <p role="status">Processing request...</p>}
    {error && <p role="alert" className="text-rose-800 dark:text-rose-300">{error}</p>}
  </fieldset>;
}

export function QuarantineReviewQueue({ onCountChange }: { onCountChange?: (count: number) => void }) {
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Review[]>();
  const [count, setCount] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const callback = useRef(onCountChange);
  useEffect(() => { callback.current = onCountChange; }, [onCountChange]);
  useEffect(() => {
    let active = true;
    setRows(undefined);
    setError('');
    api('?status=' + status + '&page=' + page).then(data => {
      if (!active) return;
      if (page && !data.requests.length) setPage(page - 1);
      setRows(data.requests);
      setCount(data.count);
      callback.current?.(data.pendingCount);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [status, page, refresh]);
  return <section className="space-y-4 text-sm text-app-primary">
    <div className="flex flex-wrap gap-2">
      {Object.entries(statuses).map(([value, label]) => <button key={value} aria-pressed={value === status}
        className={value === status ? primary : control} onClick={() => { setStatus(value); setPage(0); setMessage(''); }}>{label}</button>)}
      <button className={control} onClick={() => setRefresh(n => n + 1)}>Refresh</button>
    </div>
    {message && <p role="status">{message}</p>}
    {error ? <p role="alert">{error}</p> : !rows ? <p>Loading requests...</p> : !rows.length ? <p>No matching review requests.</p> :
      rows.map(row => <article key={row.requestId} className="space-y-3 break-words rounded-xl border border-app-primary bg-app-secondary p-4">
        <h3 className="text-base font-semibold"><a href={'/meet/owlcms/' + row.parentMeetId} className="underline">{row.parent.meet_name}</a> / {row.parent.start_date} / {statuses[row.status as keyof typeof statuses]}</h3>
        <p>{row.requestKind === 'revision' ? 'Possible revision: same competition name and start date, different file.' : 'Exact duplicate: the file matches the original upload. A separate competition cannot be created.'}</p>
        <p className="text-app-secondary">{row.fileName} / {new Date(row.createdAt).toLocaleString()}</p>
        <p>{row.submitterName} ({row.submitterEmail})</p>
        <blockquote className="whitespace-pre-wrap border-l-2 border-indigo-400 pl-3">{row.explanation}</blockquote>
        {row.createdMeetId && row.archivePath && <a className="underline" href={'/meet/owlcms/' + row.createdMeetId}>View separate competition #{row.createdMeetId}</a>}
        {row.decisionNotes && <p>Decision notes: {row.decisionNotes}</p>}
        {row.status === 'approved' && !row.archivePath && <p>Archive synchronization pending.</p>}
        <Comparison row={row} done={text => { setMessage(text); setRefresh(n => n + 1); }} />
      </article>)}
    {count > 25 && <div className="flex gap-3">
      <button className={control} disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
      <button className={control} disabled={(page + 1) * 25 >= count} onClick={() => setPage(page + 1)}>Next</button>
    </div>}
  </section>;
}
