/**
 * The time of day in the game and how long a rest is (plan
 * 20261229_plan_shared_rest.md, steps 2 and 3). A moment is a day of the
 * campaign's calendar with minutes since midnight; every day has 24 hours.
 *
 * The bounds of a rest are a house rule built on the SRD's lengths (Short
 * Rest 1 hour, Long Rest 8 hours): what lies between counts as short.
 */
import { DAY_MINUTES, absoluteDay, addDays, isValidDate, type CalendarPayload, type GameDate } from '.';

export interface GameMoment {
  date: GameDate;
  /** Minutes since midnight */
  time: number;
}

/** Parts of the day with their first minute, in the order of the day; the night goes on over midnight */
export const DAY_PARTS = [
  { id: 'morning', from: 5 * 60 },
  { id: 'forenoon', from: 9 * 60 },
  { id: 'noon', from: 12 * 60 },
  { id: 'afternoon', from: 14 * 60 },
  { id: 'evening', from: 18 * 60 },
  { id: 'night', from: 22 * 60 },
] as const;
export type DayPart = (typeof DAY_PARTS)[number]['id'];

/** The time a DM role starts with who only knows the part of the day */
export const DAY_PART_TIMES: Readonly<Record<DayPart, number>> = { morning: 7 * 60, forenoon: 10 * 60, noon: 12 * 60, afternoon: 14 * 60 + 30, evening: 20 * 60, night: 0 };

export const dayPartOf = (time: number): DayPart => DAY_PARTS.findLast((part) => time >= part.from)?.id ?? 'night';

/** The moment `minutes` later, across midnight, months and years */
export function addMinutes(calendar: Pick<CalendarPayload, 'months'>, moment: GameMoment, minutes: number): GameMoment {
  const total = moment.time + minutes;
  const days = Math.floor(total / DAY_MINUTES);
  return { date: days === 0 ? moment.date : addDays(calendar, moment.date, days), time: total - days * DAY_MINUTES };
}

/** Minutes until the clock shows `time` the next time: more than 0, at most a day */
export const minutesUntil = (from: number, time: number): number => (time - from + DAY_MINUTES) % DAY_MINUTES || DAY_MINUTES;

/** Lengths of a rest in minutes; more than a day passes only in the calendar */
export const REST_MINUTES = { min: 60, trance: 4 * 60, long: 8 * 60, max: DAY_MINUTES } as const;
/** SRD: so long nobody starts another Long Rest after one; the DM may decide otherwise */
export const BETWEEN_LONG_RESTS = 16 * 60;

/** Minutes since the last Long Rest of those who rest at `from`, while they are too few; null when nothing speaks against another one */
export function tooSoonAfter(calendar: Pick<CalendarPayload, 'months' | 'longRest'>, from: GameMoment, party: string | undefined): number | null {
  const last = calendar.longRest;
  if (!last || !isValidDate(calendar, from.date) || (last.party && party && last.party !== party)) return null;
  const since = (absoluteDay(calendar, from.date) - absoluteDay(calendar, last.date)) * DAY_MINUTES + from.time - last.time;
  // Before it: a DM role turned the calendar back
  return since >= 0 && since < BETWEEN_LONG_RESTS ? since : null;
}

export type RestLength = 'short' | 'long';

/**
 * What a rest of this length is; null when it is none (too short or longer
 * than a day). `trance`: the character finishes a Long Rest in 4 hours.
 */
export function restOfLength(minutes: number, trance = false): RestLength | null {
  if (!Number.isInteger(minutes) || minutes < REST_MINUTES.min || minutes > REST_MINUTES.max) return null;
  return minutes >= (trance ? REST_MINUTES.trance : REST_MINUTES.long) ? 'long' : 'short';
}
