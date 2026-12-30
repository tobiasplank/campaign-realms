/** The moments of a rest in words, with the campaign's calendar or without one. */
import type { TranslationDictionary } from '../../i18n/en';
import { DAY_MINUTES, formatGameDate, weekdayOf, type CalendarPayload } from '../../lib/calendar';
import { addMinutes, type GameMoment } from '../../lib/calendar/time';
import type { RestPlan } from '../../lib/rests/plan';
import { clockText, lengthText } from '../../lib/rests/texts';
import { formatMessage } from '../../lib/ui/format';

export interface RestDates {
  /** null for a campaign that has only the time of day */
  calendar: CalendarPayload | null;
  formats: TranslationDictionary['calendar']['formats'];
}

export const crossesMidnight = ({ from, minutes }: RestPlan): boolean => from.time + minutes > DAY_MINUTES;

/** A date that no longer fits the calendar (a DM role changed its months meanwhile) is not shown */
export function dateText({ calendar, formats }: RestDates, { date }: GameMoment): string | null {
  return calendar && calendar.months[date.month] && date.day <= calendar.months[date.month].days ? formatGameDate(calendar, date, formats) : null;
}

export const restEnd = (calendar: CalendarPayload, { from, minutes }: RestPlan): GameMoment => addMinutes(calendar, from, minutes);

/** "8 Stunden, bis Freitag 4:30 Uhr" */
export function spanText(plan: RestPlan, { calendar, formats }: RestDates, lang: string, t: TranslationDictionary['rests']): string {
  const length = lengthText(plan.minutes, lang);
  const time = formatMessage(t.clock, { time: clockText((plan.from.time + plan.minutes) % DAY_MINUTES) });
  // Until midnight sharp is still the same evening for everybody at the table
  if (!crossesMidnight(plan)) return formatMessage(t.sameDay, { length, time });
  const end = calendar && restEnd(calendar, plan);
  const weekday = calendar && end ? weekdayOf(calendar, end.date) : null;
  const day = calendar && end ? (weekday !== null ? calendar.weekdays[weekday] : dateText({ calendar, formats }, end)) : null;
  return day ? formatMessage(t.otherDay, { length, day, time }) : formatMessage(t.dayAfter, { length, time });
}
