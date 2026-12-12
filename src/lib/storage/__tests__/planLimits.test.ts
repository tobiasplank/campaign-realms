import { describe, expect, it } from 'vitest';
import { MB, parsePlanLimitsInput, toFormValue } from '../planLimits';

describe('parsePlanLimitsInput', () => {
  it('converts megabytes to bytes and keeps counts', () => {
    expect(parsePlanLimitsInput({ user_text_bytes: 5, max_owned_characters: '12' })).toEqual({
      ok: true,
      values: { user_text_bytes: 5 * MB, max_owned_characters: 12 },
    });
  });

  it('rejects values outside the range, fractions and unknown keys', () => {
    expect(parsePlanLimitsInput({ max_owned_campaigns: 0 })).toEqual({ ok: false, field: 'max_owned_campaigns' });
    expect(parsePlanLimitsInput({ campaign_media_bytes: 99999 })).toEqual({ ok: false, field: 'campaign_media_bytes' });
    expect(parsePlanLimitsInput({ max_owned_characters: 2.5 })).toEqual({ ok: false, field: 'max_owned_characters' });
    expect(parsePlanLimitsInput({ max_owned_characters: '' })).toEqual({ ok: false, field: 'max_owned_characters' });
    expect(parsePlanLimitsInput({ max_campaign_seats: 1 })).toEqual({ ok: false, field: 'max_campaign_seats' });
    expect(parsePlanLimitsInput({ plan: 'pro' })).toEqual({ ok: false, field: null });
    expect(parsePlanLimitsInput(null)).toEqual({ ok: false, field: null });
  });

  it('shows byte limits in megabytes', () => {
    expect(toFormValue('campaign_media_bytes', 100 * MB)).toBe(100);
    expect(toFormValue('max_owned_campaigns', 3)).toBe(3);
  });
});
