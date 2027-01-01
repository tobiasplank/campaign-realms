import { afterEach, expect, it, vi } from 'vitest';
import { CLOSING_ALARMS } from '../alarms';
import { fetchClosingAccounts } from '../client';

afterEach(() => vi.unstubAllGlobals());

it('the admin page reads every kind of trouble the server reports', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ success: true, accounts: [], checkedAt: null, alarms: [...CLOSING_ALARMS], backup: null }));
  expect((await fetchClosingAccounts()).alarms).toEqual([...CLOSING_ALARMS]);
  expect(CLOSING_ALARMS).toContain('listBroken');
});
