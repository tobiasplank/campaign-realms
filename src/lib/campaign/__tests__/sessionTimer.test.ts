import { describe, expect, it } from 'vitest';
import { extendedEnd, lengthLabel, remainingParts, timerState, validPlannedEnd } from '../sessionTimer';

const START = '2026-12-12T18:00:00.000Z';
const at = (iso: string) => Date.parse(iso);

describe('session timer', () => {
  it('computes elapsed and remaining time', () => {
    const state = timerState(START, '2026-12-12T21:00:00.000Z', at('2026-12-12T19:30:00.000Z'));
    expect(state?.remaining).toBeCloseTo(0.5);
    expect(state?.elapsedMs).toBe(90 * 60000);
    expect(state?.overdue).toBe(false);
  });

  it('marks a passed end as overdue and clamps', () => {
    const state = timerState(START, '2026-12-12T19:00:00.000Z', at('2026-12-12T19:10:00.000Z'));
    expect(state).toMatchObject({ overdue: true, remainingMs: 0, remaining: 0, elapsedMs: 3600000 });
    expect(timerState(START, START, at(START))).toBeNull();
  });

  it('rounds minutes up', () => {
    expect(remainingParts(61 * 60000 + 1)).toEqual({ hours: 1, minutes: 2, totalMinutes: 62 });
    expect(remainingParts(1)).toEqual({ hours: 0, minutes: 1, totalMinutes: 1 });
  });

  it('labels lengths', () => {
    const units = { hours: 'h', minutes: 'min' };
    expect(lengthLabel(210, units)).toBe('3 h 30 min');
    expect(lengthLabel(120, units)).toBe('2 h');
    expect(lengthLabel(45, units)).toBe('45 min');
  });

  it('extends from the planned end, or from now once it passed', () => {
    const now = at('2026-12-12T20:00:00.000Z');
    expect(extendedEnd('2026-12-12T21:00:00.000Z', 30, now).toISOString()).toBe('2026-12-12T21:30:00.000Z');
    expect(extendedEnd('2026-12-12T19:00:00.000Z', 15, now).toISOString()).toBe('2026-12-12T20:15:00.000Z');
    expect(extendedEnd(null, 15, now).toISOString()).toBe('2026-12-12T20:15:00.000Z');
  });

  it('accepts planned ends in the future within 24 hours of the start', () => {
    const now = at('2026-12-12T19:00:00.000Z');
    expect(validPlannedEnd('2026-12-12T22:00:00.000Z', at(START), now)).not.toBeNull();
    expect(validPlannedEnd('2026-12-12T18:30:00.000Z', at(START), now)).toBeNull();
    expect(validPlannedEnd('2026-12-13T19:00:00.000Z', at(START), now)).toBeNull();
    expect(validPlannedEnd('soon', at(START), now)).toBeNull();
  });
});
