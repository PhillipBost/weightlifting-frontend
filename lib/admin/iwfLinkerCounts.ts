const marker = '__IWF_LINKER_SUMMARY_JSON__:';

export function parseNewlyStaged(logs: string): number | undefined {
  const line = logs.split('\n').find(value => value.trimStart().startsWith(marker));
  if (line) {
    try {
      const summary = JSON.parse(line.trimStart().slice(marker.length));
      if (typeof summary?.ambiguousStagedToReview === 'number') {
        return summary.ambiguousStagedToReview;
      }
    } catch {
      // A truncated summary can still have a complete console breakdown.
    }
  }

  const match = logs.match(/Newly staged:\s*(\d+)/i)
    ?? logs.match(/Staging\s+(\d+)\s+ambiguous\s+cross-federation/i)
    ?? logs.match(/Would stage\s+(\d+)\s+new\s+ambiguous/i);
  return match ? Number(match[1]) : undefined;
}
