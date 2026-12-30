import { expect, it, vi } from 'vitest';
import type { APIContext } from 'astro';
import { POST } from '../../../pages/api/user/language';
import type { SessionAssurance } from '../mfaGate';

const unshown: SessionAssurance = { current: 'aal1', next: 'aal1', confirmed: null };

async function choose(user: object | null, assurance: SessionAssurance | null) {
  const updateUser = vi.fn(async () => ({ error: null }));
  const cookies = { set: vi.fn(), delete: vi.fn() };
  const request = new Request('https://realm.test/api/user/language', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'de' }) });
  const context = { request, cookies, locals: { t: (key: string) => key, user, assurance, supabase: { auth: { updateUser } } } };
  const answer = await POST(context as unknown as APIContext);
  return { status: answer.status, device: cookies.set.mock.calls.length, account: updateUser.mock.calls.length };
}

it('changes the account only after the second factor, this device always', async () => {
  expect(await choose(null, null)).toEqual({ status: 200, device: 1, account: 0 });
  expect(await choose({ id: 'u' }, unshown)).toEqual({ status: 200, device: 1, account: 0 });
  expect(await choose({ id: 'u' }, { ...unshown, confirmed: 'mail' })).toEqual({ status: 200, device: 1, account: 1 });
});
