/**
 * Day dividers for streams and lists (plan 20261219_plan_ui_feedback_round,
 * T3 "with label"): which entries start a new local day, and the label of
 * that day: "Today", "Yesterday", or the weekday with date.
 */

/** The local calendar day of a timestamp, comparable as a string */
export function dayKey(at: string | Date): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

/** Whole local days from `at` to `now` (0 = today, 1 = yesterday) */
function daysAgo(at: Date, now: Date): number {
  const start = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((start(now) - start(at)) / 86_400_000);
}

/** "Today", "Yesterday" (in the locale), otherwise weekday and date, the year only when it differs */
export function dayLabel(at: string | Date, locale: string, now: Date = new Date()): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  const ago = daysAgo(date, now);
  if (ago === 0 || ago === 1) {
    const text = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-ago, 'day');
    return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
  }
  return new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  }).format(date);
}

/** Day and month in words, the year only when it differs: for lists and lines that name a day */
export function shortDay(at: string | Date, locale: string, now: Date = new Date()): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) }).format(date);
}

/** "today 21:06" and "yesterday 21:06" within a sentence, before that the day alone */
export function dayTime(at: string | Date, locale: string, now: Date = new Date()): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  const ago = daysAgo(date, now);
  if (ago === 0 || ago === 1) return `${new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-ago, 'day')} ${new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date)}`;
  return shortDay(date, locale, now);
}

/**
 * For each entry, the label of its day if it starts a new day in the list
 * (the first entry always does), otherwise null.
 */
export function dayBreaks<T>(items: readonly T[], at: (item: T) => string, locale: string, now: Date = new Date()): (string | null)[] {
  let previous: string | null = null;
  return items.map((item) => {
    const key = dayKey(at(item));
    if (key === previous) return null;
    previous = key;
    return dayLabel(at(item), locale, now);
  });
}
