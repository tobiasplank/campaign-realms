/**
 * What the head of the campaign's overview says about the session (redesign,
 * stage 5): since when it runs, how much time is left and until when. Shared
 * by the server's first paint and the page's script, which gets the texts.
 */
import { formatMessage } from '../ui/format';
import { remainingParts, timerState, type RunningSession } from './sessionTimer';

export type SessionTimes = Pick<RunningSession, 'startedAt' | 'plannedEndAt'>;

interface Texts {
  idle: string;
  /** With `{time}` */
  since: string;
  /** With `{left}` and `{time}` */
  left: string;
  /** With `{time}`: the planned end has passed */
  over: string;
}

/** "2 Stunden 43 Minuten" */
export function longDuration(lang: string, hours: number, minutes: number): string {
  const unit = (value: number, name: 'hour' | 'minute') => new Intl.NumberFormat(lang, { style: 'unit', unit: name, unitDisplay: 'long' }).format(value);
  return [hours > 0 && unit(hours, 'hour'), (minutes > 0 || hours === 0) && unit(minutes, 'minute')].filter(Boolean).join(' ');
}

export function sessionLines(session: SessionTimes | null, texts: Texts, lang: string, now: number): { state: string; left: string } {
  if (!session) return { state: texts.idle, left: '' };
  const clock = new Intl.DateTimeFormat(lang, { timeStyle: 'short' });
  const state = formatMessage(texts.since, { time: clock.format(new Date(session.startedAt)) });
  const timer = session.plannedEndAt ? timerState(session.startedAt, session.plannedEndAt, now) : null;
  if (!timer || !session.plannedEndAt) return { state, left: '' };
  const time = clock.format(new Date(session.plannedEndAt));
  const { hours, minutes } = remainingParts(timer.remainingMs);
  return { state, left: formatMessage(timer.overdue ? texts.over : texts.left, { left: longDuration(lang, hours, minutes), time }) };
}
