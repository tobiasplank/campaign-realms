import { describe, expect, it } from 'vitest';
import { campaignStorageBreakdown, formatBytes, isRateLimitError, limitsFor, parseQuotaError, storageNotice } from '../quota';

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
  const plan = { user_text_bytes: 1, user_media_bytes: 2, campaign_text_bytes: 3, campaign_media_bytes: 4, campaign_map_bytes: 5 };
  it('picks the limits of the subject', () => {
    expect(limitsFor('user', plan)).toEqual({ textBytes: 1, mediaBytes: 2, mapBytes: 0 });
    expect(limitsFor('campaign', plan)).toEqual({ textBytes: 3, mediaBytes: 4, mapBytes: 5 });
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

describe('campaignStorageBreakdown', () => {
  it('splits the text storage per area and puts the rest into other', () => {
    const rows = [
      { module: 'chat', text_bytes: 1000 },
      { module: 'logs', text_bytes: 500 },
      { module: 'content', text_bytes: 2000 },
      { module: 'bogus', text_bytes: 99 },
    ];
    expect(campaignStorageBreakdown(rows, 4000)).toEqual({ chat: 1000, logs: 500, content: 2000, other: 500 });
  });

  it('never reports a negative rest', () => {
    expect(campaignStorageBreakdown([{ module: 'chat', text_bytes: 300 }], 100).other).toBe(0);
    expect(campaignStorageBreakdown([], 0)).toEqual({ chat: 0, logs: 0, content: 0, other: 0 });
  });
});

describe('storageNotice', () => {
  it('tells of a filling storage on the overview and of a nearly full one everywhere', () => {
    expect(storageNotice(799, 1000, true)).toBeNull();
    expect(storageNotice(800, 1000, true)).toEqual({ level: 'near', percent: 80 });
    expect(storageNotice(800, 1000, false)).toBeNull();
    expect(storageNotice(949, 1000, false)).toBeNull();
    expect(storageNotice(950, 1000, false)).toEqual({ level: 'full', percent: 95 });
  });

  it('says full only when it is, and never more', () => {
    expect(storageNotice(999, 1000, false)?.percent).toBe(99);
    expect(storageNotice(1200, 1000, true)?.percent).toBe(100);
    expect(storageNotice(5, 0, true)).toBeNull();
  });
});
