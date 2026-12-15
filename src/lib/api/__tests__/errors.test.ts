/** Mapping of database errors to localized API answers (audit fix plan WP-10). */
import { describe, expect, it, vi } from 'vitest';
import { dbErrorResponse, errorCode } from '../errors';

const body = async (response: Response) => (await response.json()) as { success: boolean; error: string };

describe('dbErrorResponse', () => {
  it('maps rights, conflicts and invalid values by code without passing the message on', async () => {
    const forbidden = dbErrorResponse({ code: '42501', message: 'new row violates row-level security policy for table "campaigns"' }, 'en', 'test');
    expect(forbidden.status).toBe(403);
    const text = await body(forbidden);
    expect(text.success).toBe(false);
    expect(text.error).not.toContain('campaigns');
    expect(dbErrorResponse({ code: '23505', message: 'Key (username)=(bram) already exists' }, 'en', 'test').status).toBe(409);
    expect(dbErrorResponse({ code: '23514', message: 'check constraint' }, 'de', 'test').status).toBe(400);
  });

  it('answers quota and rate limits first', () => {
    expect(dbErrorResponse({ code: 'PT429', message: 'rate_limited' }, 'en', 'test').status).toBe(429);
  });

  it('logs unknown errors by code only and answers 500', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = dbErrorResponse({ code: 'XX000', message: 'secret title "The Lost Mine"' }, 'en', 'test', 'api.campaign.updateFailed');
    expect(response.status).toBe(500);
    expect((await body(response)).error).toBe('The campaign settings could not be saved.');
    expect(JSON.stringify(log.mock.calls)).not.toContain('Lost Mine');
    log.mockRestore();
  });
});

describe('errorCode', () => {
  it('prefers the code, then the status, never the message', () => {
    expect(errorCode({ code: '23505', message: 'x' })).toBe('23505');
    expect(errorCode({ status: 422, message: 'user@example.test is invalid' })).toBe('status 422');
    expect(errorCode(new TypeError('boom'))).toBe('TypeError');
    expect(errorCode('text')).toBe('unknown');
  });
});
