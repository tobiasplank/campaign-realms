/** An account that stays because somebody signed in again: who hears of it, and how often (plan 20261225_plan_account_deletion.md) */
import { beforeEach, expect, it, vi } from 'vitest';
import { keepAccount } from '../kept';

const server = vi.hoisted(() => ({ answer: { data: true as unknown, error: null as null | { code: string } }, mails: [] as string[], asked: [] as unknown[] }));
vi.mock('../../mail/security', () => ({ sendSecurityMail: async (_user: unknown, kind: string) => void server.mails.push(kind) }));
vi.mock('../../supabase', () => ({
  createSupabaseServiceClient: () => ({
    rpc: async (...call: unknown[]) => {
      server.asked.push(call);
      return server.answer;
    },
  }),
}));

const USER = { id: 'mira', email: 'mira@example.test', user_metadata: {} };
const keep = async () => {
  const jar: string[] = [];
  await keepAccount({ url: new URL('https://realm.example/dashboard'), cookies: { set: (name: string) => jar.push(name) } } as unknown as Parameters<typeof keepAccount>[0], USER);
  return { jar, mails: server.mails };
};

beforeEach(() => Object.assign(server, { answer: { data: true, error: null }, mails: [], asked: [] }));

it('says so once, on the page and by mail', async () => {
  expect(await keep()).toEqual({ jar: ['realm_account_kept'], mails: ['accountKept'] });
  expect(server.asked).toEqual([['keep_account', { p_user_id: 'mira' }]]);
});

it.each([
  ['it was told before', { data: false, error: null }],
  ['the database could not say', { data: null, error: { code: '57014' } }],
])('says nothing when %s', async (_what, answer) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  server.answer = answer;
  expect(await keep()).toEqual({ jar: [], mails: [] });
});
