import { AuthApiError, AuthRetryableFetchError, AuthUnknownError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { isOutage } from '../outage';

describe('answers of the sign-in service', () => {
  it('counts refusals as answers', () => {
    expect(isOutage(null)).toBe(false);
    for (const status of [400, 401, 403, 404, 422]) expect(isOutage(new AuthApiError('refused', status, 'refused'))).toBe(false);
  });

  it('counts everything else as no answer', () => {
    expect(isOutage(new AuthRetryableFetchError('fetch failed', 0))).toBe(true);
    expect(isOutage(new AuthApiError('unavailable', 500, 'unexpected_failure'))).toBe(true);
    expect(isOutage(new AuthUnknownError('not readable', null))).toBe(true);
    expect(isOutage(new AuthApiError('too many', 429, 'over_request_rate_limit'))).toBe(true);
    expect(isOutage('text')).toBe(true);
  });
});
