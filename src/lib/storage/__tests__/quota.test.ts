import { describe, expect, it } from 'vitest';
import { formatBytes, isRateLimitError, limitsFor, parseQuotaError } from '../quota';

describe('parseQuotaError', () => {
  it('reads the exceeded quota from the database error', () => {
    expect(parseQuotaError({ code: 'PT413', message: 'quota_exceeded', details: 'campaign_media' })).toBe('campaign_media');
    expect(parseQuotaError({ code: 'PT413', message: 'quota_exceeded', details: 'owned_campaigns' })).toBe('owned_campaigns');
    expect(parseQuotaError({ code: 'PT413', message: 'quota_exceeded', details: 'owned_campaigns_transfer' })).toBe(
      'owned_campaigns_transfer',
    );
    expect(parseQuotaError({ code: 'PT413', message: 'quota_exceeded', details: 'owned_characters' })).toBe('owned_characters');
  });

  it('ignores other errors', () => {
    expect(parseQuotaError({ code: '42501', message: 'permission denied' })).toBeNull();
    expect(parseQuotaError(null)).toBeNull();
  });

  it('falls back to a generic quota for unknown details', () => {
    expect(parseQuotaError({ code: 'PT413', message: 'quota_exceeded', details: 'something' })).toBe('user_text');
  });

  it('detects rate limits', () => {
    expect(isRateLimitError({ code: 'PT429', message: 'rate_limited' })).toBe(true);
    expect(isRateLimitError({ code: 'PT413', message: 'quota_exceeded' })).toBe(false);
  });
});

describe('limitsFor', () => {
  const plan = { user_text_bytes: 1, user_media_bytes: 2, campaign_text_bytes: 3, campaign_media_bytes: 4 };
  it('picks the limits of the subject', () => {
    expect(limitsFor('user', plan)).toEqual({ textBytes: 1, mediaBytes: 2 });
    expect(limitsFor('campaign', plan)).toEqual({ textBytes: 3, mediaBytes: 4 });
  });
});

describe('formatBytes', () => {
  it('formats with the locale separator', () => {
    expect(formatBytes(512, 'en')).toBe('512 B');
    expect(formatBytes(3.2 * 1024 * 1024, 'de')).toBe('3,2 MB');
    expect(formatBytes(100 * 1024 * 1024, 'en')).toBe('100 MB');
    expect(formatBytes(-5, 'en')).toBe('0 B');
  });
});
