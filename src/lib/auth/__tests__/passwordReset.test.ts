import { describe, expect, it } from 'vitest';
import { aboutUser, hasRecentRecovery, newPasswordError, PASSWORD_RESET_WINDOW_MS } from '../passwordReset';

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

describe('newPasswordError', () => {
  it('checks presence, match and the rules', async () => {
    expect(await newPasswordError('', '', {})).toBe('missingFields');
    expect(await newPasswordError(12, 12, {})).toBe('missingFields');
    expect(await newPasswordError('vR7#mq2Zt!wK', 'vR7#mq2Zt!wk', {})).toBe('passwordMismatchError');
    expect(await newPasswordError('CampaignRealms2026!', 'CampaignRealms2026!', {})).toBe('passwordRules');
    expect(await newPasswordError('vR7#mq2Zt!wK', 'vR7#mq2Zt!wK', {})).toBeNull();
  });
  it('knows whose password it is', async () => {
    const about = aboutUser({ email: 'anna@example.test', user_metadata: { username: 'songbird' } });
    expect(await newPasswordError('xK7!Songbird-wq', 'xK7!Songbird-wq', about)).toBe('passwordRules');
    expect(aboutUser({ user_metadata: { username: 7 } }).username).toBeNull();
  });
});
