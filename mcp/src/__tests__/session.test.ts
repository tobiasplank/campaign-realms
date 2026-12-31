/** The assistant's sign-in with a second factor and a remembered device */
import { afterEach, expect, it, vi } from 'vitest';
import type { DeviceSecret } from '../deviceSecret';
import { CookieJar } from '../runtime';
import { Session, SessionError } from '../session';

afterEach(() => vi.unstubAllGlobals());

it('sends the secret it keeps, and keeps what the server gives out', async () => {
  const stored = { secret: 'old' as string | null };
  const device: DeviceSecret = { read: async () => stored.secret ?? '', write: async (secret) => void (stored.secret = secret) };
  const sent: Record<string, unknown>[] = [];
  const answers: object[] = [
    { success: true, mfaRequired: true, codeFrom: 'mail', user: { id: 'mira' } }, { success: true, device: 'new' },
    { success: true, user: { id: 'mira' } },
    { success: true, mfaRequired: true, codeFrom: 'app', user: { id: 'mira' } }, { success: true },
  ];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body)) as Record<string, unknown>), Response.json(answers.shift())));
  const session = new Session({ base: new URL('http://localhost'), jar: new CookieJar(), onUnauthorized: null }, device);

  expect([await session.signIn('mira', 'x'), session.codeFrom]).toEqual(['second-factor', 'mail']);
  expect(await session.secondFactor('ABCD-EFGH', true)).toBe('locked');
  expect(sent).toMatchObject([{ client: 'assistant', device: 'old' }, { client: 'assistant', remember: 'yes' }]);
  expect(stored.secret).toBe('new');
  expect(await session.signIn('mira', 'x')).toBe('locked');
  expect(sent[2]).toMatchObject({ device: 'new' });
  await session.signIn('mira', 'x');
  await session.secondFactor('123456');
  expect(sent.at(-1)).not.toHaveProperty('remember');
  expect(stored.secret).toBeNull();
});

it.each([
  [429, { error: 'text', code: 'tooManyCodes' }, 'wait', 'second-factor'],
  [429, { error: 'text', code: 'tooManyCodesAccount' }, 'wait', 'second-factor'],
  [400, { error: 'text', code: 'wrong' }, 'second-factor', 'second-factor'],
  [400, { error: 'text', code: 'spent', restart: true }, 'second-factor', 'signed-out'],
])('tells a wrong code from one nobody looked at (%i, %o)', async (status, body, code, phase) => {
  const answers = [Response.json({ success: true, mfaRequired: true, user: { id: 'mira' } }), Response.json(body, { status })];
  vi.stubGlobal('fetch', async () => answers.shift());
  const session = new Session({ base: new URL('http://localhost'), jar: new CookieJar(), onUnauthorized: null });
  await session.signIn('mira', 'x');
  const error: unknown = await session.secondFactor('123456').catch((err: unknown) => err);
  expect(error).toBeInstanceOf(SessionError);
  expect(error).toMatchObject({ code, reason: body.code });
  expect(session.phase).toBe(phase);
});
