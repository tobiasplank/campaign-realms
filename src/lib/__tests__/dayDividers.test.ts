import { describe, expect, it } from 'vitest';
import { dayBreaks, dayKey, dayLabel, dayTime } from '../ui/dayDividers';

const now = new Date(2026, 11, 20, 18, 0);

describe('day dividers', () => {
  it('names today and yesterday in the locale', () => {
    expect(dayLabel(new Date(2026, 11, 20, 0, 5), 'de', now)).toBe('Heute');
    expect(dayLabel(new Date(2026, 11, 19, 23, 59), 'de', now)).toBe('Gestern');
    expect(dayLabel(new Date(2026, 11, 19, 8, 0), 'en', now)).toBe('Yesterday');
  });

  it('shows weekday and date before that, the year only when it differs', () => {
    expect(dayLabel(new Date(2026, 11, 17, 12, 0), 'de', now)).toBe('Donnerstag, 17. Dezember');
    expect(dayLabel(new Date(2025, 11, 17, 12, 0), 'de', now)).toBe('Mittwoch, 17. Dezember 2025');
  });

  it('names the time within a sentence for today and yesterday, before that the day', () => {
    expect(dayTime(new Date(2026, 11, 20, 9, 6), 'de', now)).toBe('heute 09:06');
    expect(dayTime(new Date(2026, 11, 19, 21, 6), 'de', now)).toBe('gestern 21:06');
    expect(dayTime(new Date(2026, 11, 17, 21, 6), 'de', now)).toBe('17. Dezember');
    expect(dayTime(new Date(2025, 11, 17, 21, 6), 'en', now)).toBe('December 17, 2025');
  });

  it('marks the first entry of each day', () => {
    const items = [new Date(2026, 11, 19, 10), new Date(2026, 11, 19, 22), new Date(2026, 11, 20, 1), new Date(2026, 11, 20, 9)].map((date) => date.toISOString());
    expect(dayBreaks(items, (item) => item, 'de', now)).toEqual(['Gestern', null, 'Heute', null]);
    expect(dayKey(items[2])).toBe(dayKey(items[3]));
  });
});
