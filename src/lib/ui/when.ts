/**
 * When something happened, in words, for lists of devices and changes
 * (settings). Pages come from the server, which knows no time zone of the
 * reader: a view starts with UTC and takes the reader's own once it runs
 * (components/settings/When.tsx).
 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar day in the zone as a count of days */
function dayOf(at: Date, timeZone: string | undefined): number {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(at);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  return Date.UTC(part('year'), part('month') - 1, part('day')) / DAY_MS;
}

const daysAgo = (at: Date, now: Date, timeZone: string | undefined): number => Math.max(0, dayOf(now, timeZone) - dayOf(at, timeZone));

/** Within a sentence: "today", "3 days ago", "2 weeks ago" */
export function agoWords(at: Date, now: Date, locale: string, timeZone?: string): string {
  const days = daysAgo(at, now, timeZone);
  const words = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  return days < 14 ? words.format(-days, 'day') : words.format(-Math.floor(days / 7), 'week');
}

/** On its own: "Today", "Yesterday", "Dec 12"; the year where it is another one */
export function dayWords(at: Date, now: Date, locale: string, timeZone?: string): string {
  const days = daysAgo(at, now, timeZone);
  if (days < 2) {
    const [first = '', ...rest] = agoWords(at, now, locale, timeZone);
    return first.toLocaleUpperCase(locale) + rest.join('');
  }
  const year = (date: Date) => date.getUTCFullYear();
  return new Intl.DateTimeFormat(locale, { timeZone, day: 'numeric', month: 'short', ...(year(at) === year(now) ? {} : { year: 'numeric' }) }).format(at);
}

/** "Today, 21:06": the day as above with the time */
export const dayTimeWords = (at: Date, now: Date, locale: string, timeZone?: string): string =>
  `${dayWords(at, now, locale, timeZone)}, ${new Intl.DateTimeFormat(locale, { timeZone, timeStyle: 'short' }).format(at)}`;

/** Day and time */
export const momentWords = (at: Date, locale: string, timeZone?: string): string => new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(at);
