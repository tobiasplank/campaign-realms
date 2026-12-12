import { describe, expect, it } from 'vitest';
import { hasRecentRecovery, PASSWORD_RESET_WINDOW_MS, validateNewPassword } from '../passwordReset';

const now = 1_800_000_000_000;
const ts = (msAgo: number) => Math.floor((now - msAgo) / 1000);

describe('hasRecentRecovery', () => {
  it('accepts a fresh recovery entry', () => {
    expect(hasRecentRecovery([{ method: 'recovery', timestamp: ts(60_000) }], now)).toBe(true);
  });
  it('accepts a one-time email token', () => {
    expect(hasRecentRecovery([{ method: 'otp', timestamp: ts(60_000) }], now)).toBe(true);
  });
  it('keeps the recovery entry after a second factor', () => {
    expect(hasRecentRecovery([{ method: 'totp', timestamp: ts(1000) }, { method: 'recovery', timestamp: ts(5000) }], now)).toBe(true);
  });
  it('rejects password sessions and old recoveries', () => {
    expect(hasRecentRecovery([{ method: 'password', timestamp: ts(1000) }], now)).toBe(false);
    expect(hasRecentRecovery([{ method: 'recovery', timestamp: ts(PASSWORD_RESET_WINDOW_MS + 1000) }], now)).toBe(false);
    expect(hasRecentRecovery(['recovery'], now)).toBe(false);
    expect(hasRecentRecovery(undefined, now)).toBe(false);
  });
});

describe('validateNewPassword', () => {
  it('checks presence, length and match', () => {
    expect(validateNewPassword('', '')).toBe('missingFields');
    expect(validateNewPassword('short', 'short')).toBe('passwordMinLengthError');
    expect(validateNewPassword('longenough1', 'longenough2')).toBe('passwordMismatchError');
    expect(validateNewPassword('longenough1', 'longenough1')).toBeNull();
  });
});
