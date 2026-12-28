/** "Sign out" ends the session of this browser only; ending all of them is asked for by name */
import type { APIContext } from 'astro';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/auth/logout';
import { trackStream } from '../../realtime/openStreams';
import { ACCOUNT_HEADER } from '../accountGuard';

const ANNA = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const BEN = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';

async function signOut(init: RequestInit, error: unknown = null, who: object = { user: { id: ANNA } }) {
  const auth = vi.fn(async (_options: unknown) => ({ error }));
  const context = { locals: { ...who, supabase: { auth: { signOut: auth } } }, request: new Request('https://realm.example/api/auth/logout', { method: 'POST', ...init }), redirect: (path: string, status: number) => new Response(null, { status, headers: { Location: path } }) };
  const response = await POST(context as unknown as APIContext);
  return { response, scopes: auth.mock.calls.map(([options]) => options) };
}
const asJson = (body: unknown, account = ANNA): RequestInit => ({ headers: { 'Content-Type': 'application/json', [ACCOUNT_HEADER]: account }, body: JSON.stringify(body) });

afterEach(() => vi.restoreAllMocks());

describe('signing out', () => {
  it('ends only this session for the form of the menu, whatever it sends', async () => {
    for (const init of [{ headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' }, {}, asJson({}), asJson({ scope: 'global' }), asJson({ other: 1 })]) {
      expect((await signOut(init)).scopes).toEqual([{ scope: 'local' }]);
    }
  });

  it('leaves this browser even when the sign-in service does not answer', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { response } = await signOut({}, { status: 503 });
    expect([response.status, response.headers.get('Location')]).toEqual([302, '/login']);
  });

  it('ends every session and stream of the account on request', async () => {
    const close = vi.fn();
    const other = vi.fn();
    const forget = [trackStream(ANNA, close), trackStream(BEN, other)];
    const { response, scopes } = await signOut(asJson({ scope: 'everywhere' }));
    expect([response.status, scopes]).toEqual([200, [{ scope: 'global' }]]);
    expect([close.mock.calls.length, other.mock.calls.length]).toEqual([1, 0]);
    forget.forEach((stop) => stop());
  });

  it('says so when the sessions were not ended', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await signOut(asJson({ scope: 'everywhere' }), { status: 503 })).response.status).toBe(503);
  });

  it('ends nothing but this session while nobody can say who is signed in', async () => {
    const unclear = { user: null, signInUnclear: true };
    const { response, scopes } = await signOut(asJson({ scope: 'everywhere' }), null, unclear);
    expect([response.status, scopes]).toEqual([503, []]);
    expect((await signOut(asJson({}), null, unclear)).scopes).toEqual([{ scope: 'local' }]);
  });

  it('never ends the sessions of another account than the page shows', async () => {
    const { response, scopes } = await signOut(asJson({ scope: 'everywhere' }, BEN));
    expect([response.status, scopes]).toEqual([403, []]);
  });
});
