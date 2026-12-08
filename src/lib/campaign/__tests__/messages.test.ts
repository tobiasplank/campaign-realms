import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MESSAGE_RETENTION,
  isMessageExpired,
  messageRetentionCutoff,
  parseMessageRetention,
} from '../messages';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-03T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * DAY);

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

describe('messageRetentionCutoff', () => {
  it('uses the number of days', () => {
    expect(messageRetentionCutoff({ ...DEFAULT_MESSAGE_RETENTION, days: 7 }, [], now)).toEqual(daysAgo(7));
  });

  it('keeps the messages of the last N sessions', () => {
    const starts = [daysAgo(1), daysAgo(9), daysAgo(4)];
    expect(messageRetentionCutoff({ mode: 'sessions', days: 30, sessions: 2 }, starts, now)).toEqual(daysAgo(4));
  });

  it('keeps everything while there are fewer sessions, and in unlimited mode', () => {
    expect(isMessageExpired(daysAgo(400), messageRetentionCutoff({ mode: 'sessions', days: 30, sessions: 3 }, [daysAgo(40)], now))).toBe(false);
    expect(isMessageExpired(daysAgo(4000), messageRetentionCutoff({ mode: 'unlimited', days: 30, sessions: 3 }, [], now))).toBe(false);
    expect(messageRetentionCutoff({ mode: 'days', days: 365, sessions: 3 }, [], now)).toEqual(daysAgo(365));
  });

  it('marks older messages as expired', () => {
    const cutoff = messageRetentionCutoff({ ...DEFAULT_MESSAGE_RETENTION, days: 7 }, [], now);
    expect(isMessageExpired(daysAgo(8), cutoff)).toBe(true);
    expect(isMessageExpired(daysAgo(6), cutoff)).toBe(false);
  });
});
