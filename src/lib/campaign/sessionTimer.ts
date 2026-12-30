/**
 * Session timer (phase S): the planned end of a running play session and
 * what the timer bar shows. Shared by the sessions API, the dashboard
 * control and the bar island.
 */

/** Longest planned session, as the database allows */
export const MAX_SESSION_MS = 24 * 60 * 60 * 1000;
/** Steps for extending a running session, in minutes: pages opened before "Change play time" (change entry 20261230-session-play-time) still send them */
export const SESSION_EXTEND_STEPS = [15, 30] as const;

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

/** Whole hours and minutes played so far */
export function playedParts(start: number, now: number): { hours: number; minutes: number } {
  const total = Math.max(Math.floor((now - start) / 60000), 0);
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** Milliseconds until the time played, the time of day or the time left shows the next minute */
export function nextClockChange(start: number, now: number, end = 0): number {
  const untilMinute = (from: number) => 60000 - ((((now - from) % 60000) + 60000) % 60000);
  return Math.min(untilMinute(start), untilMinute(0), untilMinute(end));
}

/** Where the bar stands with reduced motion: twenty steps, full until the first is over and never empty before the end */
export function barStep(remaining: number): number {
  return Math.max(Math.ceil(remaining * 20 - 1e-9) / 20, 0);
}

/** Color of the bar at that share, as its animation shows it (session-clock.late.css) */
export type BarTone = 'start' | 'mid' | 'end';
export const barTone = (remaining: number): BarTone => (remaining > 0.5 ? 'start' : remaining > 0.15 ? 'mid' : 'end');

/**
 * Hour and minute "Change play time" starts with: the planned end, or once it
 * passed or none is planned `ahead` minutes from now, up to a quarter hour.
 */
export function suggestedClock(plannedEndAt: string | null, now: number, ahead: number): { hour: number; minute: number } {
  const planned = plannedEndAt ? Date.parse(plannedEndAt) : NaN;
  if (planned > now) {
    const end = new Date(planned);
    return { hour: end.getHours(), minute: end.getMinutes() };
  }
  const later = new Date(now + ahead * 60000);
  const rounded = Math.ceil((later.getHours() * 60 + later.getMinutes()) / 15) * 15;
  return { hour: Math.floor(rounded / 60) % 24, minute: rounded % 60 };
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

/** Planned end of a timer started now; null for a length of zero or past 24 hours */
export function endFromTimer(hours: number, minutes: number, now: number): Date | null {
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || minutes < 0 || minutes > 59) return null;
  const ms = (hours * 60 + minutes) * 60000;
  if (ms <= 0 || ms > MAX_SESSION_MS) return null;
  return new Date(now + ms);
}

/**
 * Planned end at a clock time in the browser's time zone. With a date
 * (YYYY-MM-DD) that day; without one the next time the clock shows it,
 * so 01:00 chosen in the evening means tonight after midnight. The minute of
 * the end `planned` so far keeps it to the second: it may end in this minute.
 */
export function endFromClock(date: string, hour: number, minute: number, now: number, planned: string | null = null): Date | null {
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const kept = planned ? new Date(planned) : null;
  const keeps = kept !== null && kept.getTime() > now && kept.getHours() === hour && kept.getMinutes() === minute;
  if (keeps && !date) return kept;
  if (date) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (!match) return null;
    const end = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), hour, minute);
    if (!Number.isFinite(end.getTime())) return null;
    return keeps && kept.toDateString() === end.toDateString() ? kept : end;
  }
  const today = new Date(now);
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, minute);
  if (end.getTime() <= now) end.setDate(end.getDate() + 1);
  return end;
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

/** Times of a session played in the past: at most 24 hours long and over by now; equal times mean only the day is known */
export function isPastSession(startedAt: unknown, endedAt: unknown, now: number): boolean {
  if (typeof startedAt !== 'string' || typeof endedAt !== 'string' || !ISO_TIME.test(startedAt) || !ISO_TIME.test(endedAt)) return false;
  const [start, end] = [Date.parse(startedAt), Date.parse(endedAt)];
  return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end >= start && end - start <= 24 * 3_600_000 && end <= now;
}

/** A session added afterwards of which only the day is known */
export const isDayOnly = (session: { startedAt: string; endedAt: string | null }): boolean => session.endedAt !== null && Date.parse(session.startedAt) === Date.parse(session.endedAt);
