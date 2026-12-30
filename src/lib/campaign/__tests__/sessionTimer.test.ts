import { describe, expect, it } from 'vitest';
import { barStep, barTone, suggestedClock, nextClockChange, playedParts, endFromClock, endFromTimer, extendedEnd, remainingParts, timerState, validPlannedEnd, isDayOnly, isPastSession } from '../sessionTimer';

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

  it('keeps the planned end when its minute has begun', () => {
    const planned = new Date(2026, 11, 12, 22, 30, 40);
    const now = new Date(2026, 11, 12, 22, 30, 10).getTime();
    expect(endFromClock('', 22, 30, now, planned.toISOString())).toEqual(planned);
    expect(endFromClock('2026-12-12', 22, 30, now, planned.toISOString())).toEqual(planned);
    expect(endFromClock('2026-12-13', 22, 30, now, planned.toISOString())).toEqual(new Date(2026, 11, 13, 22, 30));
    expect(endFromClock('', 22, 31, now, planned.toISOString())).toEqual(new Date(2026, 11, 12, 22, 31));
    expect(endFromClock('', 22, 30, planned.getTime(), planned.toISOString())).toEqual(new Date(2026, 11, 13, 22, 30));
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

describe('sessions of the past', () => {
  const now = Date.parse('2026-12-22T20:00:00.000Z');
  it('must be over and at most a day long', () => {
    expect(isPastSession('2026-11-12T18:00:00.000Z', '2026-11-12T22:00:00.000Z', now)).toBe(true);
    expect(isPastSession('2026-11-12T12:00:00.000Z', '2026-11-12T12:00:00.000Z', now)).toBe(true);
    expect(isPastSession('2026-12-22T18:00:00.000Z', '2026-12-22T21:00:00.000Z', now)).toBe(false);
    expect(isPastSession('2026-11-12T18:00:00.000Z', '2026-11-12T17:00:00.000Z', now)).toBe(false);
    expect(isPastSession('2026-11-12T18:00:00.000Z', '2026-11-13T18:00:01.000Z', now)).toBe(false);
    expect(isPastSession('2026-11-12', '2026-11-12', now)).toBe(false);
    expect(isPastSession(1, 2, now)).toBe(false);
  });
  it('knows sessions with only a day', () => {
    expect(isDayOnly({ startedAt: '2026-11-12T12:00:00+00:00', endedAt: '2026-11-12T12:00:00.000Z' })).toBe(true);
    expect(isDayOnly({ startedAt: '2026-11-12T12:00:00.000Z', endedAt: null })).toBe(false);
  });
});

describe('time played', () => {
  const start = Date.parse('2026-12-29T18:00:30Z');
  it('counts whole minutes and never less than none', () => {
    expect(playedParts(start, start + (2 * 60 + 14) * 60000 + 59999)).toEqual({ hours: 2, minutes: 14 });
    expect(playedParts(start, start + 25 * 3_600_000)).toEqual({ hours: 25, minutes: 0 });
    // A device whose clock is behind the server's
    expect(playedParts(start, start - 90000)).toEqual({ hours: 0, minutes: 0 });
  });

  it('waits until the next minute of the session or of the clock, whichever comes first', () => {
    expect(nextClockChange(start, start)).toBe(30000);
    expect(nextClockChange(start, start + 30000)).toBe(30000);
    expect(nextClockChange(start, start + 10000)).toBe(20000);
    expect(nextClockChange(start, start - 10000)).toBe(10000);
  });

  it('moves on with the minute of the planned end too', () => {
    const start = at(START);
    expect(nextClockChange(start, start + 10000, start + 3600000 + 15000)).toBe(5000);
    expect(nextClockChange(start, start + 3600000 - 20, start + 3600000)).toBe(20);
  });

  it('empties the bar in twenty steps with reduced motion', () => {
    expect([1, 0.96, 0.95, 0.5, 0.01, 0].map(barStep)).toEqual([1, 1, 0.95, 0.5, 0.05, 0]);
    expect([1, 0.51, 0.5, 0.16, 0.15, 0].map(barTone)).toEqual(['start', 'start', 'mid', 'mid', 'end', 'end']);
  });

  it('starts the dialog with the planned end, else with a quarter hour ahead', () => {
    const now = new Date(2026, 11, 12, 21, 50).getTime();
    expect(suggestedClock(new Date(2026, 11, 12, 22, 37).toISOString(), now, 30)).toEqual({ hour: 22, minute: 37 });
    expect(suggestedClock(new Date(2026, 11, 12, 21, 30).toISOString(), now, 30)).toEqual({ hour: 22, minute: 30 });
    expect(suggestedClock(null, new Date(2026, 11, 12, 23, 50).getTime(), 30)).toEqual({ hour: 0, minute: 30 });
  });
});
