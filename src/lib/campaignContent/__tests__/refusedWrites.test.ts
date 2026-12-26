/** Members see a refused write without "Report bug", so a missing grant has to show in the server's log */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contentWriteError } from '../server';

afterEach(() => vi.restoreAllMocks());

describe('writes the database refuses', () => {
  it('logs a missing right by its code, never its text', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(contentWriteError({ code: '42501', message: 'permission denied for table campaign_content' }, 'en').status).toBe(403);
    expect(log.mock.calls).toEqual([['[campaign-content] Refused by the database:', '42501']]);
  });

  it('says nothing for refusals it knows', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(contentWriteError({ code: '42501', details: 'paper_on_table' }, 'en').status).toBe(403);
    expect(contentWriteError({ code: '40001' }, 'en').status).toBe(409);
    expect(log).not.toHaveBeenCalled();
  });
});
