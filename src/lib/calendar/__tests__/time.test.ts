import { describe, expect, it } from 'vitest';
import { addDays, addWeek, formatGameDate, fromAbsoluteDay, absoluteDay, monthGrid, parseCalendar, weekdayOf, type CalendarPayload } from '..';
import { addMinutes, dayPartOf, DAY_PART_TIMES, minutesUntil, restOfLength, tooSoonAfter } from '../time';

/** Ten weekdays, a feast of one day outside the week, a year of 41 days */
const odd: CalendarPayload = {
  v: 1,
  months: [
    { name: 'Rime', days: 15 },
    { name: 'Feast of Lamps', days: 1, outsideWeek: true },
    { name: 'Sowing', days: 25 },
  ],
  weekdays: ['Ash', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir', 'Gorse', 'Hazel', 'Ivy', 'Juniper'],
  yearLabel: '',
  firstWeekday: 3,
  current: { year: 2, month: 1, day: 1 },
  time: 870,
};
const formats = { withWeekday: '{weekday}, {day} {month} {year}', withoutWeekday: '{day} {month} {year}' };

describe('time of day in the calendar', () => {
  it('reads the time, the feast days and a row with only the time', () => {
    expect(parseCalendar(odd)).toEqual(odd);
    expect(parseCalendar({ ...odd, clockOnly: true })).toEqual({ ...odd, clockOnly: true });
    for (const time of [-1, 1440, 3.5, '870', null]) expect(parseCalendar({ ...odd, time })).toBeNull();
    expect(parseCalendar({ ...odd, clockOnly: false })).toBeNull();
    expect(parseCalendar({ ...odd, months: [{ name: 'Rime', days: 15, outsideWeek: false }] })).toBeNull();
  });
});

describe('days outside the week', () => {
  it('have no weekday, and the week goes on after them', () => {
    const before = { year: 1, month: 0, day: 15 };
    const feast = addDays(odd, before, 1);
    const after = addDays(odd, before, 2);
    expect(feast).toEqual({ year: 1, month: 1, day: 1 });
    expect(weekdayOf(odd, before)).toBe(7);
    expect(weekdayOf(odd, feast)).toBeNull();
    expect(weekdayOf(odd, after)).toBe(8);
    expect(formatGameDate(odd, feast, formats)).toBe('1 Feast of Lamps 1');
  });
  it('follow one another without a gap in every other day, also across years and before year 1', () => {
    let last: number | null = null;
    for (let day = -120; day < 120; day++) {
      const date = fromAbsoluteDay(odd, day);
      expect(absoluteDay(odd, date)).toBe(day);
      const weekday = weekdayOf(odd, date);
      if (weekday === null) {
        expect(date.month).toBe(1);
        continue;
      }
      if (last !== null) expect(weekday).toBe((last + 1) % 10);
      last = weekday;
    }
  });
  it('stand in the grid without weekdays before them', () => {
    expect(monthGrid(odd, 1, 1)).toEqual([[1, ...Array<null>(9).fill(null)]]);
  });
  it('lengthen the way to the same weekday of the next week', () => {
    const from = { year: 1, month: 0, day: 10 };
    expect(addWeek(odd, from)).toEqual({ year: 1, month: 2, day: 5 });
    expect(weekdayOf(odd, addWeek(odd, from))).toBe(weekdayOf(odd, from));
    expect(addWeek(odd, { year: 1, month: 1, day: 1 })).toEqual({ year: 1, month: 2, day: 10 });
    expect(addWeek(odd, { year: 1, month: 2, day: 1 })).toEqual({ year: 1, month: 2, day: 11 });
  });
});

const weekless: CalendarPayload = { ...odd, weekdays: [], firstWeekday: 0 };

describe('moments', () => {
  it('pass midnight, the feast, the year and calendars without a week', () => {
    expect(addMinutes(odd, { date: { year: 2, month: 0, day: 15 }, time: 1320 }, 480)).toEqual({ date: { year: 2, month: 1, day: 1 }, time: 360 });
    expect(addMinutes(odd, { date: { year: 2, month: 2, day: 25 }, time: 870 }, 1440)).toEqual({ date: { year: 3, month: 0, day: 1 }, time: 870 });
    expect(addMinutes(weekless, { date: { year: 2, month: 1, day: 1 }, time: 0 }, 60)).toEqual({ date: { year: 2, month: 1, day: 1 }, time: 60 });
    expect(addMinutes(odd, { date: { year: 2, month: 0, day: 1 }, time: 30 }, -60)).toEqual({ date: { year: 1, month: 2, day: 25 }, time: 1410 });
  });
  it('count to the next time the clock shows a time', () => {
    expect(minutesUntil(870, 270)).toBe(840);
    expect(minutesUntil(870, 930)).toBe(60);
    expect(minutesUntil(870, 870)).toBe(1440);
  });
  it('name the part of the day', () => {
    expect([0, 299, 300, 540, 720, 840, 1080, 1320, 1439].map(dayPartOf)).toEqual(['night', 'night', 'morning', 'forenoon', 'noon', 'afternoon', 'evening', 'night', 'night']);
    for (const [part, time] of Object.entries(DAY_PART_TIMES)) expect(dayPartOf(time)).toBe(part);
  });
});

describe('16 hours between two Long Rests', () => {
  const party = '0b7a4c1e-52d8-4e6f-9a3b-71c5d2e8f604';
  const other = '1c8b5d2f-63e9-4f70-8b4c-82d6e3f9a715';
  const feast = { date: { year: 2, month: 1, day: 1 }, time: 270 };
  const rested = { ...odd, longRest: feast };
  it('counts from its end, across the feast day, and not backwards', () => {
    expect(tooSoonAfter(odd, feast, undefined)).toBeNull();
    expect(tooSoonAfter(rested, feast, undefined)).toBe(0);
    expect(tooSoonAfter(rested, { ...feast, time: 1229 }, party)).toBe(959);
    expect(tooSoonAfter(rested, { ...feast, time: 1230 }, undefined)).toBeNull();
    expect(tooSoonAfter(rested, { date: { year: 2, month: 2, day: 1 }, time: 0 }, undefined)).toBeNull();
    expect(tooSoonAfter(rested, { date: { year: 2, month: 0, day: 15 }, time: 1400 }, undefined)).toBeNull();
  });
  it('leaves another group alone', () => {
    const one = { ...odd, longRest: { ...feast, party } };
    expect(tooSoonAfter(one, feast, party)).toBe(0);
    expect(tooSoonAfter(one, feast, undefined)).toBe(0);
    expect(tooSoonAfter(one, feast, other)).toBeNull();
  });
  it('is read strictly', () => {
    const one = { ...odd, longRest: { ...feast, party } };
    expect(parseCalendar(one)).toEqual(one);
    for (const longRest of [null, { ...feast, time: 1440 }, { ...feast, date: { year: 2, month: 1, day: 2 } }, { ...feast, party: 'all' }, { ...feast, more: 1 }]) expect(parseCalendar({ ...odd, longRest })).toBeNull();
  });
});

describe('length of a rest (house rule)', () => {
  it('is short from 1 hour, long from 8 hours to a day', () => {
    expect([0, 59, 60, 479, 480, 1440, 1441, 90.5].map((minutes) => restOfLength(minutes))).toEqual([null, null, 'short', 'short', 'long', 'long', null, null]);
  });
  it('is long from 4 hours for those who trance', () => {
    expect([59, 239, 240, 480].map((minutes) => restOfLength(minutes, true))).toEqual([null, 'short', 'long', 'long']);
  });
});
