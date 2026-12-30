/** Taken is the name of a confirmed account; trying again with one's own finds it free. */
import { expect, it, vi } from 'vitest';
import { isNameTaken } from '../freeName';

type Clients = Parameters<typeof isNameTaken>;

const ask = (holder: { id: string } | null, user?: { email_confirmed_at?: string } | null) => {
  const names = { select: () => names, ilike: () => names, maybeSingle: async () => ({ data: holder, error: null }) };
  const service = user === undefined ? null : { auth: { admin: { getUserById: async () => ({ data: { user }, error: user ? null : { code: 'user_not_found' } }) } } };
  return isNameTaken({ from: () => names } as unknown as Clients[0], service as unknown as Clients[1], 'Mira');
};

it('counts a name only once its account is confirmed', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  expect(await ask(null, null)).toBe(false);
  expect(await ask({ id: 'a' }, {})).toBe(false);
  expect(await ask({ id: 'a' }, { email_confirmed_at: '2026-12-30T10:00:00Z' })).toBe(true);
  // Unknown is taken
  expect(await ask({ id: 'a' }, null)).toBe(true);
  expect(await ask({ id: 'a' })).toBe(true);
});
