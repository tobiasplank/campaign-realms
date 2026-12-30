/**
 * How long the private journal of a campaign the member left stays readable
 * (phase J2); apart from `left.ts`, so that a list of them needs no keys.
 */

export const LEFT_JOURNAL_DAYS = 30;

const DAY_MS = 86_400_000;

/** When the nightly job deletes the journal */
export function readableUntil(leftAt: string): Date {
  return new Date(new Date(leftAt).getTime() + LEFT_JOURNAL_DAYS * DAY_MS);
}

/** Whole days left before deletion, never below 0 */
export function daysLeft(leftAt: string, now: Date): number {
  return Math.max(0, Math.ceil((readableUntil(leftAt).getTime() - now.getTime()) / DAY_MS));
}
