/**
 * Session timer (phase S): the planned end of a running play session and
 * what the timer bar shows. Shared by the sessions API, the dashboard
 * control and the bar island.
 */

/** Longest planned session, as the database allows */
export const MAX_SESSION_MS = 24 * 60 * 60 * 1000;
/** Lengths the DM picks from when starting a session, in minutes */
export const SESSION_LENGTH_PRESETS = [60, 120, 180, 210, 240, 300] as const;
/** Steps for extending a running session, in minutes */
export const SESSION_EXTEND_STEPS = [15, 30] as const;
/** Share of time left below which the bar turns amber, and red */
export const SESSION_BAR_MID = 0.5;
export const SESSION_BAR_END = 0.15;

export interface RunningSession {
  id: string;
  startedAt: string;
  plannedEndAt: string | null;
  /** Planning folder the session is played from (phase P) */
  planFolderId?: string | null;
}

export interface TimerState {
  durationMs: number;
  elapsedMs: number;
  remainingMs: number;
  /** Share of the planned time still left, 0 to 1 */
  remaining: number;
  overdue: boolean;
}

export function timerState(startedAt: string, plannedEndAt: string, now: number): TimerState | null {
  const start = Date.parse(startedAt);
  const end = Date.parse(plannedEndAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const durationMs = end - start;
  const elapsedMs = Math.min(Math.max(now - start, 0), durationMs);
  const remainingMs = Math.max(end - now, 0);
  return { durationMs, elapsedMs, remainingMs, remaining: remainingMs / durationMs, overdue: now >= end };
}

/** Whole minutes left, rounded up so "1 minute" shows until the end */
export function remainingParts(remainingMs: number): { hours: number; minutes: number; totalMinutes: number } {
  const totalMinutes = Math.ceil(remainingMs / 60000);
  return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60, totalMinutes };
}

/** "3 h 30 min" style label of a preset length */
export function lengthLabel(minutes: number, units: { hours: string; minutes: string }): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} ${units.hours}` : '', rest ? `${rest} ${units.minutes}` : ''].filter(Boolean).join(' ');
}

/** New planned end after extending: from the planned end, or from now once it passed */
export function extendedEnd(plannedEndAt: string | null, minutes: number, now: number): Date {
  const planned = plannedEndAt ? Date.parse(plannedEndAt) : NaN;
  const base = Number.isFinite(planned) && planned > now ? planned : now;
  return new Date(base + minutes * 60000);
}

/** A planned end the database accepts: after now and at most 24 hours after the start */
export function validPlannedEnd(value: unknown, startedAt: number, now: number): Date | null {
  if (typeof value !== 'string' || value.length > 40) return null;
  const end = Date.parse(value);
  if (!Number.isFinite(end) || end <= now || end - startedAt > MAX_SESSION_MS) return null;
  return new Date(end);
}
