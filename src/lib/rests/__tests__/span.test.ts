/** The end of a rest in words (src/components/rests/restTime.ts). */
import { describe, expect, it } from 'vitest';
import { spanText } from '../../../components/rests/restTime';
import { en } from '../../../i18n/en';
import type { CalendarPayload } from '../../calendar';

const calendar: CalendarPayload = {
  v: 1,
  months: [
    { name: 'Rime', days: 15 },
    { name: 'Feast of Lamps', days: 1, outsideWeek: true },
  ],
  weekdays: ['Ash', 'Birch'],
  yearLabel: '',
  firstWeekday: 0,
  current: { year: 2, month: 0, day: 14 },
};
const until = (day: number, minutes: number, known: CalendarPayload | null = calendar) => spanText({ v: 1, minutes, from: { date: { year: 2, month: 0, day }, time: 1230 } }, { calendar: known, formats: en.calendar.formats }, 'en', en.rests);

describe('end of a rest', () => {
  it('names the day only after midnight', () => {
    expect(until(14, 60)).toBe('1 hour, until 21:30');
    expect(until(14, 480)).toBe('8 hours, until Birch 4:30');
  });
  it('names the date where the day has no weekday, and neither without a calendar', () => {
    expect(until(15, 480)).toBe('8 hours, until 1 Feast of Lamps 2, 4:30');
    expect(until(15, 480, null)).toBe('8 hours, until 4:30 the next day');
  });
});
