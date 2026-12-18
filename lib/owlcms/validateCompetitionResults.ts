// Signed actual lift fields are the authoritative individual attempt evidence.
const ACTUAL_LIFT_FIELDS = [
  ['snatch1ActualLift', 'snatch1'], ['snatch2ActualLift', 'snatch2'], ['snatch3ActualLift', 'snatch3'],
  ['cleanJerk1ActualLift', 'cj1', 'cleanJerk1'], ['cleanJerk2ActualLift', 'cj2', 'cleanJerk2'],
  ['cleanJerk3ActualLift', 'cj3', 'cleanJerk3']
] as const;

function finiteLiftValue(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function validateCompetitionResults(athletes: unknown[]) {
  let athletesWithAttempts = 0;
  let athletesWithMadeLifts = 0;
  let athletesWithOnlyMisses = 0;
  let madeAttempts = 0;
  let failedAttempts = 0;

  for (const athlete of athletes) {
    if (!athlete || typeof athlete !== 'object') continue;
    const record = athlete as Record<string, unknown>;
    let athleteMade = 0;
    let athleteFailed = 0;

    for (const aliases of ACTUAL_LIFT_FIELDS) {
      const field = aliases.find(key => record[key] != null);
      if (!field) continue;
      const lift = finiteLiftValue(record[field]);
      if (lift === null || lift === 0) continue;
      if (lift > 0) athleteMade++;
      else athleteFailed++;
    }

    if (athleteMade || athleteFailed) {
      athletesWithAttempts++;
      madeAttempts += athleteMade;
      failedAttempts += athleteFailed;
      if (athleteMade) athletesWithMadeLifts++;
      else athletesWithOnlyMisses++;
    } else if (['bestSnatch', 'bestCleanJerk', 'bestCj', 'total'].some(field => (finiteLiftValue(record[field]) ?? 0) > 0)) {
      // A positive result summary establishes lifting activity without inventing individual attempts.
      athletesWithAttempts++;
      athletesWithMadeLifts++;
    }
  }

  const totalAthletes = athletes.length;
  const athletesWithoutAttempts = totalAthletes - athletesWithAttempts;
  const hasResults = athletesWithAttempts > 0;
  const rejectionReason = hasResults ? null : totalAthletes === 0
    ? 'Competition export contains 0 athletes and no lifting results.'
    : `Competition export contains ${totalAthletes} athletes but 0 recorded lifting attempts. This appears to be a preliminary entry list rather than competition results.`;

  return {
    has_results: hasResults,
    is_partial: hasResults && athletesWithoutAttempts > 0,
    total_athletes: totalAthletes,
    athletes_with_attempts: athletesWithAttempts,
    athletes_without_attempts: athletesWithoutAttempts,
    athletes_with_made_lifts: athletesWithMadeLifts,
    athletes_with_only_misses: athletesWithOnlyMisses,
    total_recorded_attempts: madeAttempts + failedAttempts,
    made_attempts: madeAttempts,
    failed_attempts: failedAttempts,
    rejection_reason: rejectionReason
  };
}
