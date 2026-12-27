/** The unlock and set-up steps hold no keys, so their vault requests name the account of the page themselves (step 2 of the key copies) */
import { afterEach, expect, it, vi } from 'vitest';
import { ACCOUNT_HEADER } from '../../auth/accountGuard';
import { loadIdentityState } from '../identity';

afterEach(() => vi.unstubAllGlobals());

it('names the account whose vault it asks for', async () => {
  const named: (string | null)[] = [];
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    named.push(new Headers(init?.headers).get(ACCOUNT_HEADER));
    return Response.json({ success: true, publicKeys: null, vaults: [] });
  });
  const user = '0193a1b2-0000-7000-8000-0000000000aa';
  expect(await loadIdentityState(user)).toEqual({ state: 'missing' });
  expect(named).toEqual([user]);
});
