import { describe, expect, it } from 'vitest';
import { ago } from '../ago';
import { dayTime } from '../dayTime';

const now = new Date(2026, 11, 30, 18, 0);
const at = (day: number, hour = 12) => new Date(2026, 11, day, hour, 8).toISOString();

describe('dayTime', () => {
  it('names the time only today, then the day', () => {
    expect(dayTime('de', at(30, 17), now)).toBe('Heute, 17:08');
    expect(dayTime('de', at(29, 23), now)).toBe('Gestern');
    expect(dayTime('de', at(27), now)).toBe('Sonntag');
    expect(dayTime('de', at(20), now)).toBe('20.12.2026');
    expect(dayTime('en', at(29), now)).toBe('Yesterday');
  });
});

describe('ago', () => {
  it('counts minutes, hours and days', () => {
    expect(ago('de', at(30, 16), now.getTime())).toBe('vor 2 Stunden');
    expect(ago('de', new Date(now.getTime() - 300_000).toISOString(), now.getTime())).toBe('vor 5 Minuten');
    expect(ago('de', at(30, 16), now.getTime(), 'short')).toBe('vor 2 Std.');
    expect(ago('de', at(28, 18), now.getTime())).toBe('vorgestern');
  });
});
