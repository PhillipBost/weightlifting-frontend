export const statuses = {
  new_results: 'New results',
  revised_results: 'Revised results',
  previously_imported: 'Previously imported',
  start_list_only: 'Start list only',
  unresolved: 'Requires review',
};
export const revisions = {
  confirmed: 'Revision confirmed',
  unchanged: 'Verified unchanged',
  unknown: 'Revision unknown',
  not_applicable: 'Not applicable',
};

export interface Competition {
  competition_name: string | null;
  competition_date: string;
  db_meet_id: number;
  iwf_event_id: string | null;
  source_url: string | null;
}

export interface Finding {
  status: keyof typeof statuses;
  revision_status: keyof typeof revisions;
  competition_name: string;
  competition_date: string | null;
  db_meet_id: number | null;
  iwf_event_id: string | null;
  discovered_at: string;
  source_url: string;
  reason: string | null;
  publications: { title: string; source_url: string; type: string; version: string | null }[];
  import_supported: boolean;
  import_parameters: null | { event_id: string; year: number; date: string; url: string; force: boolean };
}

export interface Discovery {
  schema_version: 1;
  from_year: number;
  to_year: number;
  discovered_at: string;
  coverage_complete: boolean;
  summary: Record<Finding['status'], number>;
  findings: Finding[];
  source_errors: { source_url: string; message: string }[];
}

export const easternYear = () => Number(new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric',
}).format(new Date()));

export function discoveryArgs(from?: number, to?: number) {
  if (from === undefined && to === undefined) return [];
  if (!from || !to || !Number.isInteger(from) || !Number.isInteger(to) ||
      from < 1998 || from > to || to > easternYear()) {
    throw new Error('Choose an inclusive year range from 1998 through ' + easternYear() + '.');
  }
  return ['--from-year', String(from), '--to-year', String(to)];
}

export function readDiscovery(value: unknown): Discovery {
  const scan = value as Discovery;
  if (scan?.schema_version !== 1) throw new Error('Missing or unsupported IWF discovery summary.');
  if (!Array.isArray(scan.findings) || !Array.isArray(scan.source_errors) ||
      typeof scan.coverage_complete !== 'boolean' || !Number.isFinite(Date.parse(scan.discovered_at)) ||
      !Number.isInteger(scan.from_year) || !Number.isInteger(scan.to_year) ||
      scan.findings.some(f => !f || !Object.hasOwn(statuses, f.status) ||
        !Object.hasOwn(revisions, f.revision_status) || !Array.isArray(f.publications) ||
        typeof f.competition_name !== 'string' || !Number.isFinite(Date.parse(f.discovered_at)) ||
        (f.iwf_event_id != null && typeof f.iwf_event_id !== 'string')) ||
      Object.keys(statuses).some(key => scan.summary?.[key as Finding['status']] !==
        scan.findings.filter(f => f.status === key).length)) {
    throw new Error('Invalid IWF discovery summary. Check the run and retry with a smaller year range.');
  }
  return scan;
}

export function canImport(f: Finding) {
  return (f.status === 'new_results' || f.status === 'revised_results') &&
    f.import_supported === true && f.import_parameters != null;
}

export function importArgs(f: Finding, simulate: boolean) {
  const p = f?.import_parameters;
  if (!p || !canImport(f) || typeof p.event_id !== 'string' || !p.event_id ||
      typeof p.force !== 'boolean' || !Number.isInteger(p.year) || !p.date || !p.url) {
    throw new Error('This finding does not support direct import.');
  }
  return ['--event-id', p.event_id, '--year', String(p.year), '--date', p.date, '--url', p.url,
    ...(p.force ? ['--force'] : []), ...(simulate ? ['--dry-run'] : [])];
}
