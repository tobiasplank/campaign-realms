import { describe, expect, it } from 'vitest';
import { isSessionUsable, SESSION_IDLE_MS, SESSION_MAX_AGE_MS } from '../identitySession';

describe('isSessionUsable', () => {
  const now = 1_000_000_000_000;

  it('accepts a fresh session', () => {
    expect(isSessionUsable({ unlockedAt: now - 1000, lastActiveAt: now - 1000 }, now)).toBe(true);
  });
  it('ends after the maximum age even when active', () => {
    expect(isSessionUsable({ unlockedAt: now - SESSION_MAX_AGE_MS, lastActiveAt: now }, now)).toBe(false);
  });
  it('ends after the idle time', () => {
    expect(isSessionUsable({ unlockedAt: now - 1000, lastActiveAt: now - SESSION_IDLE_MS }, now)).toBe(false);
  });
  it('rejects timestamps from the future (clock tampering)', () => {
    expect(isSessionUsable({ unlockedAt: now + 60_000, lastActiveAt: now + 60_000 }, now)).toBe(false);
  });
});
