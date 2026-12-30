/** "Sign out" ends the session of this browser only; ending all of them is asked for by name */
import type { APIContext } from 'astro';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/auth/logout';
import { signInMark, trackStream } from '../../realtime/openStreams';
import { ACCOUNT_HEADER } from '../accountGuard';

const ANNA = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const BEN = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';

const forgot = vi.hoisted(() => [] as string[]);
vi.mock('../trustedDevices', async (original) => ({ ...(await original<typeof import('../trustedDevices')>()), forgetTrust: async (id: string) => Boolean(forgot.push(id)) }));

/** `errors`: what the sign-in service answers, one after the other, then that all went well */
async function signOut(init: RequestInit, errors: unknown[] = [], token = true, who: object = { user: { id: ANNA } }) {
  const answers = [...errors];
  const answer = async () => ({ error: answers.shift() ?? null });
  const auth = vi.fn((_options: unknown) => answer());
  const again = vi.fn((_token: string, _scope: string) => answer());
  const getSession = async () => ({ data: { session: token ? { access_token: 'token' } : null } });
  forgot.length = 0;
  const context = { cookies: { get: () => undefined, has: () => false, set: () => undefined, delete: () => undefined }, locals: { ...who, supabase: { auth: { signOut: auth, getSession, admin: { signOut: again } } } }, request: new Request('https://realm.example/api/auth/logout', { method: 'POST', ...init }), redirect: (path: string, status: number) => new Response(null, { status, headers: { Location: path } }) };
  const response = await POST(context as unknown as APIContext);
  return { response, scopes: auth.mock.calls.map(([options]) => options), again: again.mock.calls };
}
const DOWN = { status: 503 };
const asJson = (body: unknown, account = ANNA): RequestInit => ({ headers: { 'Content-Type': 'application/json', [ACCOUNT_HEADER]: account }, body: JSON.stringify(body) });

afterEach(() => vi.restoreAllMocks());

describe('signing out', () => {
  it('ends only this session for the form of the menu, whatever it sends', async () => {
    for (const init of [{ headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' }, {}, asJson({}), asJson({ scope: 'global' }), asJson({ other: 1 })]) {
      expect((await signOut(init)).scopes).toEqual([{ scope: 'local' }]);
      expect(forgot).toEqual([]);
    }
  });

  it('leaves this browser even when the sign-in service does not answer', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { response, again } = await signOut({}, [DOWN, DOWN]);
    expect([response.status, response.headers.get('Location')]).toEqual([302, '/login']);
    expect([again, logged.mock.calls.length]).toEqual([[['token', 'local']], 1]);
  });

  it('asks the service once more, with the token the browser no longer has', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await signOut({}, [DOWN])).again).toEqual([['token', 'local']]);
    expect((await signOut(asJson({ scope: 'everywhere' }), [DOWN])).scopes).toEqual([{ scope: 'global' }, { scope: 'global' }]);
    expect(logged).not.toHaveBeenCalled();
    // Nothing to ask with
    expect((await signOut({}, [DOWN], false)).again).toEqual([]);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('closes the live connections of the account, also when the service fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const close = vi.fn();
    const forget = trackStream(ANNA, close);
    await signOut({}, [DOWN, DOWN]);
    expect(close).toHaveBeenCalledTimes(1);
    forget();
  });

  it('ends every session and stream of the account on request', async () => {
    const close = vi.fn();
    const other = vi.fn();
    const forget = [trackStream(ANNA, close), trackStream(BEN, other)];
    const { response, scopes } = await signOut(asJson({ scope: 'everywhere' }));
    expect([response.status, scopes, forgot]).toEqual([200, [{ scope: 'global' }], [ANNA]]);
    expect([close.mock.calls.length, other.mock.calls.length]).toEqual([1, 0]);
    forget.forEach((stop) => stop());
  });

  it('says so when the sessions were not ended', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await signOut(asJson({ scope: 'everywhere' }), [DOWN, DOWN])).response.status).toBe(503);
  });

  it('ends nothing but this session while nobody can say who is signed in', async () => {
    const unclear = { user: null, signInUnclear: true };
    const { response, scopes } = await signOut(asJson({ scope: 'everywhere' }), [], true, unclear);
    expect([response.status, scopes]).toEqual([503, []]);
    expect((await signOut(asJson({}), [], true, unclear)).scopes).toEqual([{ scope: 'local' }]);
  });

  it('closes the streams of this browser while nobody can say who is signed in, and no others', async () => {
    const [tab, device, other] = [vi.fn(), vi.fn(), vi.fn()];
    const forget = [trackStream(ANNA, tab, 'signals', { signIn: signInMark('token') }), trackStream(ANNA, device, 'signals', { signIn: signInMark('of another device') }), trackStream(BEN, other)];
    await signOut({}, [], true, { user: null, signInUnclear: true });
    expect([tab, device, other].map((close) => close.mock.calls.length)).toEqual([1, 0, 0]);
    forget.forEach((stop) => stop());
  });

  it('never ends the sessions of another account than the page shows', async () => {
    const { response, scopes } = await signOut(asJson({ scope: 'everywhere' }, BEN));
    expect([response.status, scopes]).toEqual([403, []]);
  });
});
