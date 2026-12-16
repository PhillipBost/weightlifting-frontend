interface IwfRun {
  status: string;
  dry_run: boolean;
  completed_at?: string | null;
  created_at: string;
  event_id?: string;
  year?: number;
  import_stats?: {
    standaloneLinker?: boolean;
    verbatimNameRefresh?: boolean;
  } | null;
}

export function latestIwfImport(runs: IwfRun[]) {
  let latest: IwfRun | undefined;
  let latestTime = -Infinity;
  for (const run of runs) {
    if (run.status !== 'SUCCESS' || run.dry_run ||
        run.import_stats?.standaloneLinker || run.import_stats?.verbatimNameRefresh) {
      continue;
    }
    const time = Date.parse(run.completed_at || run.created_at);
    if (time > latestTime) {
      latest = run;
      latestTime = time;
    }
  }
  return latest;
}
