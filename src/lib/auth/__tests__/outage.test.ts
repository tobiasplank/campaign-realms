import { AuthApiError, AuthRetryableFetchError, AuthUnknownError } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { isUnclear } from '../sessionEnd';

describe('answers of the sign-in service', () => {
  it('counts refusals as answers', () => {
    expect(isUnclear(null)).toBe(false);
    for (const status of [400, 401, 403, 404, 422]) expect(isUnclear(new AuthApiError('refused', status, 'refused'))).toBe(false);
  });

  it('counts everything else as no answer', () => {
    expect(isUnclear(new AuthRetryableFetchError('fetch failed', 0))).toBe(true);
    expect(isUnclear(new AuthApiError('unavailable', 500, 'unexpected_failure'))).toBe(true);
    expect(isUnclear(new AuthUnknownError('not readable', null))).toBe(true);
    expect(isUnclear(new AuthApiError('too many', 429, 'over_request_rate_limit'))).toBe(true);
    expect(isUnclear(new AuthApiError('renewed by another request', 409, 'conflict'))).toBe(true);
  });
});
