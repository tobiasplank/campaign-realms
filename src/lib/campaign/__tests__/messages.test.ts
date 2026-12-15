import { describe, expect, it } from 'vitest';
import { parseMessageRetention } from '../messages';

describe('parseMessageRetention', () => {
  it('accepts the allowed ranges', () => {
    expect(parseMessageRetention({ mode: 'days', days: 1, sessions: 10 })).toEqual({ mode: 'days', days: 1, sessions: 10 });
    expect(parseMessageRetention({ mode: 'sessions', days: 30, sessions: 1 })).toEqual({ mode: 'sessions', days: 30, sessions: 1 });
    expect(parseMessageRetention({ mode: 'days', days: 365, sessions: 3 })).toEqual({ mode: 'days', days: 365, sessions: 3 });
    expect(parseMessageRetention({ mode: 'unlimited', days: 90, sessions: 10 })).toEqual({ mode: 'unlimited', days: 90, sessions: 10 });
  });

  it('rejects values outside the limits, unknown modes and non-integers', () => {
    expect(parseMessageRetention({ mode: 'days', days: 366, sessions: 3 })).toBeNull();
    expect(parseMessageRetention({ mode: 'days', days: 0, sessions: 3 })).toBeNull();
    expect(parseMessageRetention({ mode: 'sessions', days: 30, sessions: 11 })).toBeNull();
    expect(parseMessageRetention({ mode: 'forever', days: 30, sessions: 3 })).toBeNull();
    expect(parseMessageRetention({ mode: 'days', days: 2.5, sessions: 3 })).toBeNull();
    expect(parseMessageRetention({ mode: 'days', days: '7', sessions: 3 })).toBeNull();
    expect(parseMessageRetention(null)).toBeNull();
  });
});
