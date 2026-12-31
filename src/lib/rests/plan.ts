/**
 * The rest of a whole group (plan 20261229_plan_shared_rest.md, step 3): how
 * long it lasts and when it begins in the game. A DM role sets it, everybody
 * sees it change; it is sealed with the campaign key. What kind of rest it is
 * follows from the length alone (`restOfLength`), for those who trance after
 * fewer hours.
 */
import type { GameDate } from '../calendar';
import { DAY_MINUTES } from '../calendar';
import { REST_MINUTES, type GameMoment } from '../calendar/time';
import { hasOnly, isInt, isObject, isUuid } from '../validate';

export interface RestPlan {
  v: 1;
  minutes: number;
  /** When it begins; without a calendar the date only counts days and is not shown */
  from: GameMoment;
  /** The group that rests; everyone of the campaign without it */
  party?: string;
}

/** Bounds of a calendar date; whether it exists there only the calendar knows */
const isDate = (value: unknown): value is GameDate & Record<string, unknown> =>
  isObject(value) && hasOnly(value, ['year', 'month', 'day']) && isInt(value.year, -99_999, 99_999) && isInt(value.month, 0, 23) && isInt(value.day, 1, 400);

export function parseRestPlan(value: unknown): RestPlan | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, ['v', 'minutes', 'from', 'party'])) return null;
  // Too short to be a rest is allowed while a DM role is still typing
  const { minutes, from, party } = value;
  if (!isInt(minutes, 0, REST_MINUTES.max)) return null;
  if (!isObject(from) || !hasOnly(from, ['date', 'time']) || !isDate(from.date) || !isInt(from.time, 0, DAY_MINUTES - 1)) return null;
  if (party !== undefined && !isUuid(party)) return null;
  const { year, month, day } = from.date;
  return { v: 1, minutes, from: { date: { year, month, day }, time: from.time }, ...(party !== undefined ? { party } : {}) };
}
