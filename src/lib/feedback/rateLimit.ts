/**
 * In-memory rate limit for feedback and bug reports (phase F). Kept in the
 * server process on purpose: a table would link the sender to the time of an
 * anonymous report. Resets on restart, which is fine for spam protection.
 */
const WINDOW_MS = 60 * 60 * 1000;
const hits = new Map<string, number[]>();

/** Records a hit; false when `key` already made `limit` hits in the last hour */
export function allowReport(key: string, limit: number, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((time) => now - time < WINDOW_MS);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) {
    for (const [other, times] of hits) if (times.every((time) => now - time >= WINDOW_MS)) hits.delete(other);
  }
  return true;
}
