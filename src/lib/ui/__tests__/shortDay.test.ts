import { describe, expect, it } from 'vitest';
import { shortDay } from '../dayDividers';

describe('shortDay', () => {
  const now = new Date(2026, 11, 30, 12);
  it('names day and month, the year only when it is another one', () => {
    expect(shortDay(new Date(2026, 11, 19), 'de', now)).toBe('19. Dezember');
    expect(shortDay(new Date(2025, 0, 2), 'de', now)).toBe('2. Januar 2025');
    expect(shortDay(new Date(2026, 11, 19), 'en', now)).toBe('December 19');
  });
});
