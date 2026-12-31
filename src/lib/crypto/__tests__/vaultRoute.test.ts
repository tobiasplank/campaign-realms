/**
 * POST /api/crypto/vault: keys and vaults go to the database in one call, and
 * what it answers decides whether the account is told by mail.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/crypto/vault';

type Call = { name: string; args: { p_user_id: string; p_keys: Record<string, unknown> | null; p_vaults: { type: string }[] } };
const server = vi.hoisted(() => ({
  /** What the database answers: vaults it replaced and whether signing keys were new */
  replaced: [] as string[],
  added: false,
  error: null as null | { code: string; details?: string },
  service: true,
  confirmed: true as boolean | undefined,
  calls: [] as unknown[],
  mails: [] as string[],
}));

vi.mock('../../mail/security', () => ({ sendSecurityMail: async (_user: unknown, kind: string) => void server.mails.push(kind) }));
vi.mock('../../auth/signInAttempt', () => ({ factorOf: async () => 'mail' }));
vi.mock('../../auth/confirmedSessions', () => ({ hasFreshCode: async () => server.confirmed }));
vi.mock('../../supabase', () => ({
  createSupabaseServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'member' } } }), getSession: async () => ({ data: { session: null } }) } }),
  createSupabaseServiceClient: () =>
    server.service
      ? {
          rpc: (name: string, args: unknown) => {
            server.calls.push({ name, args });
            return { single: async () => (server.error ? { data: null, error: server.error } : { data: { replaced: server.replaced, added_signing_keys: server.added }, error: null }) };
          },
        }
      : null,
}));

const b64 = (bytes: number, fill = 7) => Buffer.from(new Uint8Array(bytes).fill(fill)).toString('base64');
const vault = (vaultType: string, iterations: number) => ({ vaultType, encryptedPrivateKey: JSON.stringify({ ciphertext: b64(80), iv: b64(12) }), kdfSalt: b64(32), iterations });
const PASSWORD = vault('password_argon2id', 3);
const SEED = vault('recovery_seed', 1);
const BOTH = ['password_argon2id', 'recovery_seed'];
const KEYS = { x25519PublicKey: b64(32), mlkemPublicKey: b64(1184), keyVersion: 1, ed25519PublicKey: b64(32), mldsaPublicKey: b64(1952) };
async function save(body: { publicKeys?: object; vaults?: object[] }) {
  const url = new URL('https://realm.example/api/crypto/vault');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const response = await POST({ locals: { locale: 'en', t: (key: string) => key }, request, url } as unknown as APIContext);
  return response.status;
}

beforeEach(() => Object.assign(server, { replaced: [], added: false, error: null, service: true, confirmed: true, calls: [], mails: [] }));
afterEach(() => vi.restoreAllMocks());

describe('storing vaults', () => {
  it.each([
    ['sets up an identity without a mail', [], true, { publicKeys: KEYS, vaults: [PASSWORD, SEED] }, []],
    ['tells about a new password and a new seed', BOTH, false, { publicKeys: KEYS, vaults: [PASSWORD, SEED] }, ['vaultPassword', 'recoverySeed']],
    ['tells about a new seed', ['recovery_seed'], false, { publicKeys: KEYS, vaults: [SEED] }, ['recoverySeed']],
    ['tells about a vault a page stores without naming the keys', ['recovery_seed'], false, { vaults: [SEED] }, ['recoverySeed']],
    ['says nothing when unlocking adds the signing keys', ['password_argon2id'], true, { publicKeys: KEYS, vaults: [PASSWORD] }, []],
    ['tells about the password when a recovery adds the signing keys', BOTH, true, { publicKeys: KEYS, vaults: [SEED, PASSWORD] }, ['vaultPassword']],
    ['tells about the seed alone, also with new signing keys', ['recovery_seed'], true, { publicKeys: KEYS, vaults: [SEED] }, ['recoverySeed']],
    ['tells about the seed when no password vault was stored', ['recovery_seed'], true, { publicKeys: KEYS, vaults: [SEED, PASSWORD] }, ['recoverySeed']],
  ])('%s', async (_name, replaced, added, body, mails) => {
    Object.assign(server, { replaced, added });
    expect(await save(body)).toBe(200);
    expect(server.mails).toEqual(mails);
  });

  it('hands keys and vaults over in one call', async () => {
    await save({ publicKeys: KEYS, vaults: [PASSWORD, SEED] });
    const [call, ...others] = server.calls as Call[];
    expect(others).toEqual([]);
    expect(call).toMatchObject({
      name: 'store_key_vaults',
      args: {
        p_user_id: 'member',
        p_keys: { x25519: KEYS.x25519PublicKey, mlkem: KEYS.mlkemPublicKey, version: 1, ed25519: KEYS.ed25519PublicKey, mldsa: KEYS.mldsaPublicKey },
        p_vaults: [
          { type: 'password_argon2id', envelope: PASSWORD.encryptedPrivateKey, salt: PASSWORD.kdfSalt, iterations: 3 },
          { type: 'recovery_seed', envelope: SEED.encryptedPrivateKey, salt: SEED.kdfSalt, iterations: 1 },
        ],
      },
    });
  });

  it.each([
    ['other keys', { code: '23505', details: 'identity_exists' }, 409],
    ['a refused shape', { code: '23514' }, 400],
    ['a missing account', { code: '42501' }, 403],
    ['a failure', { code: '57014' }, 500],
  ])('sends no mail after %s', async (_name, error, status) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Object.assign(server, { error, replaced: BOTH });
    expect(await save({ publicKeys: KEYS, vaults: [PASSWORD] })).toBe(status);
    expect(server.mails).toEqual([]);
  });

  it('tells the database whether a code was shown, and sends the page for one', async () => {
    server.confirmed = false;
    Object.assign(server, { error: { code: '42501', details: 'code_needed' } });
    expect(await save({ publicKeys: KEYS, vaults: [PASSWORD] })).toBe(401);
    expect(server.calls).toMatchObject([{ args: { p_confirmed: false } }]);
    expect(server.mails).toEqual([]);
  });

  it('stores nothing while nobody can say whether a code was shown', async () => {
    server.confirmed = undefined;
    expect(await save({ publicKeys: KEYS, vaults: [PASSWORD] })).toBe(503);
    expect(server.calls).toEqual([]);
  });

  it('hands over the earlier passwords as they came', async () => {
    const usedPasswords = PASSWORD.encryptedPrivateKey;
    expect(await save({ usedPasswords } as object)).toBe(200);
    expect(server.calls).toMatchObject([{ args: { p_vaults: [], p_used_passwords: usedPasswords, p_confirmed: true } }]);
    expect(await save({ usedPasswords: 'plain text' } as object)).toBe(400);
  });

  it('stores nothing without the service role', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    server.service = false;
    expect(await save({ publicKeys: KEYS, vaults: [PASSWORD] })).toBe(500);
    expect(server.calls).toEqual([]);
  });
});
