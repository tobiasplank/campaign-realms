import { describe, expect, it } from 'vitest';
import { absoluteDay, addDays, addMonths, clampDate, daysInYear, defaultCalendar, formatGameDate, formatGameDay, fromAbsoluteDay, monthGrid, parseCalendar, shortWeekdays, weekdayOf, type CalendarPayload } from '..';

const calendar: CalendarPayload = {
  v: 1,
  months: [
    { name: 'Frost', days: 30 },
    { name: 'Thaw', days: 10 },
    { name: 'Bloom', days: 20 },
  ],
  weekdays: ['One', 'Two', 'Three', 'Four', 'Five'],
  yearLabel: 'AR',
  firstWeekday: 2,
  current: { year: 1492, month: 1, day: 5 },
};
const formats = { withWeekday: '{weekday}, {day} {month} {year}', withoutWeekday: '{day} {month} {year}' };

describe('calendar parser', () => {
  it('accepts a valid calendar', () => {
    expect(parseCalendar(calendar)).toEqual(calendar);
    expect(parseCalendar(defaultCalendar('en'))?.months).toHaveLength(12);
  });
  it('rejects invalid dates and shapes', () => {
    expect(parseCalendar({ ...calendar, current: { year: 1, month: 1, day: 11 } })).toBeNull();
    expect(parseCalendar({ ...calendar, current: { year: 1, month: 3, day: 1 } })).toBeNull();
    expect(parseCalendar({ ...calendar, months: [] })).toBeNull();
    expect(parseCalendar({ ...calendar, firstWeekday: 5 })).toBeNull();
    expect(parseCalendar({ ...calendar, extra: true })).toBeNull();
    expect(parseCalendar({ ...calendar, weekdays: [], firstWeekday: 0 })?.weekdays).toEqual([]);
  });
});

describe('calendar arithmetic', () => {
  it('round-trips absolute days, also before year 1', () => {
    expect(daysInYear(calendar)).toBe(60);
    for (const date of [calendar.current, { year: 1, month: 0, day: 1 }, { year: 0, month: 2, day: 20 }, { year: -3, month: 1, day: 4 }]) {
      expect(fromAbsoluteDay(calendar, absoluteDay(calendar, date))).toEqual(date);
    }
    expect(absoluteDay(calendar, { year: 1, month: 0, day: 1 })).toBe(0);
  });
  it('adds days across months and years', () => {
    expect(addDays(calendar, { year: 1, month: 2, day: 20 }, 1)).toEqual({ year: 2, month: 0, day: 1 });
    expect(addDays(calendar, { year: 1, month: 1, day: 1 }, -1)).toEqual({ year: 1, month: 0, day: 30 });
    expect(addMonths(calendar, { year: 1, month: 0, day: 30 }, 1)).toEqual({ year: 1, month: 1, day: 10 });
    expect(addMonths(calendar, { year: 1, month: 2, day: 3 }, 1)).toEqual({ year: 2, month: 0, day: 3 });
    expect(addMonths(calendar, { year: 1, month: 0, day: 3 }, -1)).toEqual({ year: 0, month: 2, day: 3 });
  });
  it('finds weekdays and formats dates', () => {
    expect(weekdayOf(calendar, { year: 1, month: 0, day: 1 })).toBe(2);
    expect(weekdayOf(calendar, { year: 0, month: 2, day: 20 })).toBe(1);
    expect(formatGameDate(calendar, { year: 1, month: 0, day: 2 }, formats)).toBe('Four, 2 Frost 1 AR');
    expect(formatGameDate({ ...calendar, weekdays: [], firstWeekday: 0, yearLabel: '' }, { year: 7, month: 2, day: 3 }, formats)).toBe('3 Bloom 7');
  });
  it('names the day alone while the year is the current one', () => {
    const short = { ...formats, dayMonth: '{day} {month}' };
    expect(formatGameDay({ ...calendar, current: { year: 1, month: 1, day: 1 } }, { year: 1, month: 0, day: 2 }, short)).toBe('2 Frost');
    expect(formatGameDay({ ...calendar, current: { year: 2, month: 1, day: 1 } }, { year: 1, month: 0, day: 2 }, short)).toBe('2 Frost 1 AR');
  });
  it('lays a month out in weeks', () => {
    const grid = monthGrid(calendar, 1, 1);
    expect(grid[0]).toEqual([null, null, 1, 2, 3]);
    expect(grid.flat().filter((day) => day !== null)).toHaveLength(10);
    expect(grid.every((row) => row.length === 5)).toBe(true);
  });
  it('matches the real weekdays in the default calendar and clamps dates', () => {
    const real = defaultCalendar('en');
    expect(real.weekdays[weekdayOf(real, { year: 1, month: 0, day: 1 })!]).toBe('Monday');
    expect(clampDate({ months: [{ name: 'A', days: 5 }] }, { year: 3, month: 2, day: 9 })).toEqual({ year: 3, month: 0, day: 5 });
  });
});

describe('short weekdays', () => {
  it('takes two letters where they differ and more where they do not', () => {
    expect(shortWeekdays(['Montag', 'Dienstag', 'Mittwoch'])).toEqual(['Mo', 'Di', 'Mi']);
    expect(shortWeekdays(['Monday', 'Tuesday', 'Thursday', 'Saturday', 'Sunday'])).toEqual(['Mo', 'Tu', 'Th', 'Sa', 'Su']);
    expect(shortWeekdays(['Sternentag', 'Steintag', 'Mond'])).toEqual(['Ster', 'Stei', 'Mond']);
  });
  it('keeps names that are the same or very short', () => {
    expect(shortWeekdays(['Tag', 'Tag', 'Ruhe'])).toEqual(['Ta', 'Ta', 'Ru']);
    expect(shortWeekdays(['A', 'B'])).toEqual(['A', 'B']);
    expect(shortWeekdays([])).toEqual([]);
  });
});
