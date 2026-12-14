import { describe, expect, it } from 'vitest';
import { endFromClock, endFromTimer, extendedEnd, remainingParts, timerState, validPlannedEnd } from '../sessionTimer';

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

  it('turns a timer into a planned end', () => {
    const now = at(START);
    expect(endFromTimer(2, 30, now)?.toISOString()).toBe('2026-12-12T20:30:00.000Z');
    expect(endFromTimer(0, 0, now)).toBeNull();
    expect(endFromTimer(24, 1, now)).toBeNull();
    expect(endFromTimer(1, 60, now)).toBeNull();
  });

  it('turns a clock time into the next matching planned end', () => {
    const now = new Date(2026, 11, 12, 19, 0).getTime();
    expect(endFromClock('', 22, 30, now)?.getTime()).toBe(new Date(2026, 11, 12, 22, 30).getTime());
    expect(endFromClock('', 1, 0, now)?.getTime()).toBe(new Date(2026, 11, 13, 1, 0).getTime());
    expect(endFromClock('2026-12-14', 18, 15, now)?.getTime()).toBe(new Date(2026, 11, 14, 18, 15).getTime());
    expect(endFromClock('14.12.2026', 18, 15, now)).toBeNull();
    expect(endFromClock('', 24, 0, now)).toBeNull();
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
