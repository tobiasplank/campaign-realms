/**
 * Campaign calendar (phase J2, decision 8 of 12.12.): months with their
 * days, weekdays, a year label and the current in-game date the DM
 * advances during play. Stored encrypted as campaign content of kind
 * 'calendar' (one row per campaign, the newest wins).
 *
 * Years have no leap days: a year is the sum of its months. Dates count
 * months from 0 and days from 1; year 1 starts on `firstWeekday`. A month
 * may stand outside the week (feast days between two months): its days have
 * no weekday, and the week goes on after it where it stopped.
 *
 * The time of day (plan 20261229_plan_shared_rest.md, step 2) stands here,
 * too. A campaign without a calendar keeps its time in the same row, marked
 * `clockOnly`: its date only counts days and is never shown.
 */
import { hasOnly, isObject, isUuid } from '../validate';

export const CALENDAR_VERSION = 1;
export const CALENDAR_LIMITS = { months: 24, weekdays: 14, name: 40, yearLabel: 40, daysPerMonth: 400, year: 99_999 } as const;

export interface CalendarMonth {
  name: string;
  days: number;
  /** "Does not count towards the week": these days have no weekday */
  outsideWeek?: true;
}

export interface GameDate {
  year: number;
  /** Index into `months`, from 0 */
  month: number;
  /** Day of the month, from 1 */
  day: number;
}

/** When the last Long Rest of the group ended; `party`: only that group rested */
export interface LongRestEnd {
  date: GameDate;
  /** Minutes since midnight */
  time: number;
  party?: string;
}

export interface CalendarPayload {
  v: 1;
  months: CalendarMonth[];
  /** Names of the weekdays; empty for calendars without weeks */
  weekdays: string[];
  /** Shown after the year ("DR"), optional */
  yearLabel: string;
  /** Weekday of the first day of year 1 */
  firstWeekday: number;
  current: GameDate;
  /** Time of day in the game, minutes since midnight; missing until a DM role says it */
  time?: number;
  /** Only the time counts: the DM has not set up a calendar */
  clockOnly?: true;
  /** Forgotten when the months change, since its date may then mean another day */
  longRest?: LongRestEnd;
}

/** Minutes of a day; every day in the game has 24 hours */
export const DAY_MINUTES = 24 * 60;

const KEYS = ['v', 'months', 'weekdays', 'yearLabel', 'firstWeekday', 'current', 'time', 'clockOnly', 'longRest'];
const isInt = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const isName = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function isValidDate(calendar: Pick<CalendarPayload, 'months'>, date: GameDate): boolean {
  const month = calendar.months[date.month];
  return isInt(date.year, -CALENDAR_LIMITS.year, CALENDAR_LIMITS.year) && month !== undefined && isInt(date.day, 1, month.days);
}

function parseLongRest(calendar: Pick<CalendarPayload, 'months'>, value: unknown): LongRestEnd | null {
  if (!isObject(value) || !hasOnly(value, ['date', 'time', 'party']) || !isObject(value.date) || !hasOnly(value.date, ['year', 'month', 'day'])) return null;
  const { time, party } = value;
  const date = { year: value.date.year, month: value.date.month, day: value.date.day } as GameDate;
  if (!isValidDate(calendar, date) || !isInt(time, 0, DAY_MINUTES - 1) || (party !== undefined && !isUuid(party))) return null;
  return { date, time, ...(party !== undefined ? { party } : {}) };
}

export function parseCalendar(value: unknown): CalendarPayload | null {
  if (!isObject(value) || value.v !== CALENDAR_VERSION || !Object.keys(value).every((key) => KEYS.includes(key))) return null;
  const { months, weekdays, yearLabel, firstWeekday, current, time, clockOnly, longRest } = value;
  if (!Array.isArray(months) || months.length === 0 || months.length > CALENDAR_LIMITS.months) return null;
  const cleanMonths: CalendarMonth[] = [];
  for (const month of months) {
    if (!isObject(month) || Object.keys(month).some((key) => key !== 'name' && key !== 'days' && key !== 'outsideWeek')) return null;
    if (!isName(month.name, CALENDAR_LIMITS.name) || !isInt(month.days, 1, CALENDAR_LIMITS.daysPerMonth)) return null;
    if (month.outsideWeek !== undefined && month.outsideWeek !== true) return null;
    cleanMonths.push({ name: month.name.trim(), days: month.days, ...(month.outsideWeek ? { outsideWeek: true } : {}) });
  }
  if (!Array.isArray(weekdays) || weekdays.length > CALENDAR_LIMITS.weekdays || !weekdays.every((name) => isName(name, CALENDAR_LIMITS.name))) return null;
  if (typeof yearLabel !== 'string' || yearLabel.length > CALENDAR_LIMITS.yearLabel) return null;
  if (!isInt(firstWeekday, 0, Math.max(0, weekdays.length - 1))) return null;
  if (!isObject(current) || Object.keys(current).some((key) => !['year', 'month', 'day'].includes(key))) return null;
  const date = { year: current.year, month: current.month, day: current.day } as GameDate;
  if (!isValidDate({ months: cleanMonths }, date)) return null;
  if (time !== undefined && !isInt(time, 0, DAY_MINUTES - 1)) return null;
  if (clockOnly !== undefined && clockOnly !== true) return null;
  const rested = longRest === undefined ? undefined : parseLongRest({ months: cleanMonths }, longRest);
  if (rested === null) return null;
  return { v: CALENDAR_VERSION, months: cleanMonths, weekdays: (weekdays as string[]).map((name) => name.trim()), yearLabel: yearLabel.trim(), firstWeekday, current: date, ...(time !== undefined ? { time } : {}), ...(clockOnly ? { clockOnly } : {}), ...(rested ? { longRest: rested } : {}) };
}

// ---------------------------------------------------------------------------
// Date arithmetic
// ---------------------------------------------------------------------------

export const daysInYear = (calendar: Pick<CalendarPayload, 'months'>): number => calendar.months.reduce((sum, month) => sum + month.days, 0);

/** Days since the first day of year 1 (negative before it) */
export function absoluteDay(calendar: Pick<CalendarPayload, 'months'>, date: GameDate): number {
  let day = (date.year - 1) * daysInYear(calendar);
  for (let index = 0; index < date.month; index++) day += calendar.months[index].days;
  return day + date.day - 1;
}

export function fromAbsoluteDay(calendar: Pick<CalendarPayload, 'months'>, value: number): GameDate {
  const perYear = daysInYear(calendar);
  const yearIndex = Math.floor(value / perYear);
  let rest = value - yearIndex * perYear;
  let month = 0;
  while (rest >= calendar.months[month].days) {
    rest -= calendar.months[month].days;
    month++;
  }
  return { year: yearIndex + 1, month, day: rest + 1 };
}

/** The date `days` later (or earlier for negative values), kept within the year limits */
export function addDays(calendar: Pick<CalendarPayload, 'months'>, date: GameDate, days: number): GameDate {
  const next = fromAbsoluteDay(calendar, absoluteDay(calendar, date) + days);
  return Math.abs(next.year) > CALENDAR_LIMITS.year ? date : next;
}

/** The same day in the next (or previous) month, clamped to that month's length */
export function addMonths(calendar: Pick<CalendarPayload, 'months'>, date: GameDate, months: number): GameDate {
  const count = calendar.months.length;
  const total = date.year * count + date.month + months;
  const year = Math.floor(total / count);
  const month = total - year * count;
  if (Math.abs(year) > CALENDAR_LIMITS.year) return date;
  return { year, month, day: Math.min(date.day, calendar.months[month].days) };
}

/** The months with only the days that belong to a week */
const inWeeks = (calendar: Pick<CalendarPayload, 'months'>) => ({ months: calendar.months.map((month) => (month.outsideWeek ? { ...month, days: 0 } : month)) });

/** Index of the weekday; null for calendars without weeks and for days outside the week */
export function weekdayOf(calendar: Pick<CalendarPayload, 'months' | 'weekdays' | 'firstWeekday'>, date: GameDate): number | null {
  const count = calendar.weekdays.length;
  if (count === 0 || calendar.months[date.month]?.outsideWeek) return null;
  return (((calendar.firstWeekday + absoluteDay(inWeeks(calendar), date)) % count) + count) % count;
}

/** The same weekday of the next week, also across days outside the week; from such a day as many days on as a week has */
export function addWeek(calendar: CalendarPayload, date: GameDate): GameDate {
  const weekday = weekdayOf(calendar, date);
  let next = addDays(calendar, date, calendar.weekdays.length);
  // At most every day of a year stands outside the week
  for (let step = 0; weekday !== null && step < daysInYear(calendar) && weekdayOf(calendar, next) !== weekday; step++) next = addDays(calendar, next, 1);
  return next;
}

export interface DateFormats {
  /** "{weekday}, {day} {month} {year}" */
  withWeekday: string;
  /** "{day} {month} {year}" */
  withoutWeekday: string;
  /** "{day} {month}" */
  dayMonth: string;
}

export function formatGameDate(calendar: CalendarPayload, date: GameDate, formats: Omit<DateFormats, 'dayMonth'>): string {
  const weekday = weekdayOf(calendar, date);
  const year = calendar.yearLabel ? `${date.year} ${calendar.yearLabel}` : String(date.year);
  const values: Record<string, string> = { day: String(date.day), month: calendar.months[date.month]?.name ?? '', year, weekday: weekday === null ? '' : calendar.weekdays[weekday] };
  return (weekday === null ? formats.withoutWeekday : formats.withWeekday).replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/** Day and month, for narrow places such as a note on a board; the year only where it is another one than today's */
export function formatGameDay(calendar: CalendarPayload, date: GameDate, formats: DateFormats): string {
  if (date.year !== calendar.current.year) return formatGameDate({ ...calendar, weekdays: [] }, date, formats);
  return formats.dayMonth.replace('{day}', String(date.day)).replace('{month}', () => calendar.months[date.month]?.name ?? '');
}

/** The shortest beginnings that keep the weekdays of a calendar apart (two letters and more), for the heads of a month */
export function shortWeekdays(names: readonly string[]): string[] {
  const letters = names.map((name) => [...name]);
  const longest = Math.max(2, ...letters.map((name) => name.length));
  const cut = (length: number) => letters.map((name) => name.slice(0, length).join('').trim());
  const all = new Set(cut(longest)).size;
  for (let length = 2; length < longest; length++) if (new Set(cut(length)).size === all) return cut(length);
  return cut(longest);
}

/**
 * Weeks of a month for a grid: each row has one cell per weekday, null
 * outside the month. Calendars without weeks get rows of seven days.
 */
export function monthGrid(calendar: CalendarPayload, year: number, month: number): (number | null)[][] {
  const columns = calendar.weekdays.length || 7;
  const offset = weekdayOf(calendar, { year, month, day: 1 }) ?? 0;
  const days = calendar.months[month]?.days ?? 0;
  const cells: (number | null)[] = [...Array<null>(offset).fill(null), ...Array.from({ length: days }, (_, index) => index + 1)];
  while (cells.length % columns !== 0) cells.push(null);
  const rows: (number | null)[][] = [];
  for (let index = 0; index < cells.length; index += columns) rows.push(cells.slice(index, index + columns));
  return rows;
}

/**
 * A starting calendar with the month and weekday names of the reader's
 * language (twelve months as in the real world, no leap years). Year 1 of
 * this calendar starts on a Monday.
 */
export function defaultCalendar(lang: string, year = 1): CalendarPayload {
  const monthFormat = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' });
  const weekdayFormat = new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' });
  const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const months = lengths.map((days, index) => ({ name: monthFormat.format(Date.UTC(2001, index, 1)), days }));
  // 1 January 2001 was a Monday
  const weekdays = Array.from({ length: 7 }, (_, index) => weekdayFormat.format(Date.UTC(2001, 0, 1 + index)));
  return { v: CALENDAR_VERSION, months, weekdays, yearLabel: '', firstWeekday: 0, current: { year, month: 0, day: 1 } };
}

/**
 * Keeps the current date valid after the DM changed months: a removed
 * month moves the date to the last month, a shorter month to its last day.
 */
export function clampDate(calendar: Pick<CalendarPayload, 'months'>, date: GameDate): GameDate {
  const month = Math.min(Math.max(0, date.month), calendar.months.length - 1);
  return { year: date.year, month, day: Math.min(Math.max(1, date.day), calendar.months[month].days) };
}
