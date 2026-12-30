/** Times of the settings in words, in the reader's own zone */
import { expect, it } from 'vitest';
import { agoWords, dayTimeWords, dayWords } from '../when';

const NOW = new Date('2026-12-30T00:30:00Z');

it('counts calendar days, not hours', () => {
  const late = new Date('2026-12-29T23:50:00Z');
  expect(dayWords(late, NOW, 'en', 'UTC')).toBe('Yesterday');
  // In Berlin both are the 30th
  expect(dayWords(late, NOW, 'de', 'Europe/Berlin')).toBe('Heute');
  // A clock that is a little ahead
  expect(agoWords(new Date('2026-12-31T01:00:00Z'), NOW, 'en', 'UTC')).toBe('today');
});

it('says days, then weeks, and names the day in a list', () => {
  expect(agoWords(new Date('2026-12-27T12:00:00Z'), NOW, 'de', 'UTC')).toBe('vor 3 Tagen');
  expect(agoWords(new Date('2026-12-12T12:00:00Z'), NOW, 'en', 'UTC')).toBe('2 weeks ago');
  expect(dayWords(new Date('2026-12-12T12:00:00Z'), NOW, 'en', 'UTC')).toBe('Dec 12');
  expect(dayWords(new Date('2025-12-12T12:00:00Z'), NOW, 'en', 'UTC')).toBe('Dec 12, 2025');
});

it('adds the time of day', () => {
  expect(dayTimeWords(new Date('2026-12-29T23:50:00Z'), NOW, 'de', 'Europe/Berlin')).toBe('Heute, 00:50');
  expect(dayTimeWords(new Date('2026-12-12T12:05:00Z'), NOW, 'de', 'UTC')).toBe('12. Dez., 12:05');
});
