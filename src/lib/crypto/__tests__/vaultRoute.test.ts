/**
 * POST /api/crypto/vault: what the server holds decides whether the account is
 * told by mail, and nothing is written while the server can't see it.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/crypto/vault';

interface Profile {
  public_key_x25519: string | null;
  public_key_mlkem: string | null;
  public_key_ed25519: string | null;
  public_key_mldsa: string | null;
}

const server = vi.hoisted(() => ({
  stored: [] as string[],
  profile: null as Profile | null,
  failing: '',
  saved: [] as string[],
  keysWritten: 0,
  mails: [] as string[],
}));

vi.mock('../../mail/security', () => ({ sendSecurityMail: async (_user: unknown, kind: string) => void server.mails.push(kind) }));
vi.mock('../../auth/profileFlags', () => ({
  updateProfileAsServer: async () => {
    server.keysWritten++;
    return true;
  },
}));
vi.mock('../../supabase', () => {
  const answer = (table: string, data: unknown) => (server.failing === table ? { data: null, error: { code: '57014' } } : { data, error: null });
  return {
    createSupabaseServiceClient: () => null,
    createSupabaseServerClient: () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'member' } } }) },
      from: (table: string) => ({
        select: () => ({
          eq: () =>
            table === 'profiles'
              ? { maybeSingle: async () => answer(table, server.profile) }
              : Promise.resolve(answer(table, server.stored.map((vault_type) => ({ vault_type })))),
        }),
        upsert: async (row: { vault_type: string }) => {
          server.saved.push(row.vault_type);
          return { error: null };
        },
      }),
    }),
  };
});

const b64 = (bytes: number, fill = 7) => Buffer.from(new Uint8Array(bytes).fill(fill)).toString('base64');
const vault = (vaultType: string, iterations: number) => ({ vaultType, encryptedPrivateKey: JSON.stringify({ ciphertext: b64(80), iv: b64(12) }), kdfSalt: b64(32), iterations });
const PASSWORD = vault('password_argon2id', 3);
const SEED = vault('recovery_seed', 1);
const BOTH = ['password_argon2id', 'recovery_seed'];
const KEYS = { x25519PublicKey: b64(32), mlkemPublicKey: b64(1184), keyVersion: 1, ed25519PublicKey: b64(32), mldsaPublicKey: b64(1952) };
const FULL: Profile = { public_key_x25519: KEYS.x25519PublicKey, public_key_mlkem: KEYS.mlkemPublicKey, public_key_ed25519: KEYS.ed25519PublicKey, public_key_mldsa: KEYS.mldsaPublicKey };
const UNSIGNED: Profile = { ...FULL, public_key_ed25519: null, public_key_mldsa: null };

async function save(body: { publicKeys?: object; vaults?: object[] }) {
  const url = new URL('https://realm.example/api/crypto/vault');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const response = await POST({ locals: { locale: 'en' }, request, url } as unknown as APIContext);
  return response.status;
}

beforeEach(() => Object.assign(server, { stored: [], profile: null, failing: '', saved: [], keysWritten: 0, mails: [] }));
afterEach(() => vi.restoreAllMocks());

describe('storing vaults', () => {
  it.each([
    ['sets up an identity without a mail', null, [], { publicKeys: KEYS, vaults: [PASSWORD, SEED] }, []],
    ['tells about a new password and a new seed', FULL, BOTH, { vaults: [PASSWORD, SEED] }, ['vaultPassword', 'recoverySeed']],
    ['tells about a new seed', FULL, BOTH, { vaults: [SEED] }, ['recoverySeed']],
    ['tells about a password stored with the known keys', FULL, BOTH, { publicKeys: KEYS, vaults: [PASSWORD] }, ['vaultPassword']],
    ['tells about both vaults stored with the known keys', FULL, BOTH, { publicKeys: KEYS, vaults: [PASSWORD, SEED] }, ['vaultPassword', 'recoverySeed']],
    ['says nothing when unlocking adds the signing keys', UNSIGNED, BOTH, { publicKeys: KEYS, vaults: [PASSWORD] }, []],
    ['tells about the password when a recovery adds the signing keys', UNSIGNED, BOTH, { publicKeys: KEYS, vaults: [SEED, PASSWORD] }, ['vaultPassword']],
    ['tells about the seed alone, also with new signing keys', UNSIGNED, BOTH, { publicKeys: KEYS, vaults: [SEED] }, ['recoverySeed']],
    ['tells about the seed when no password vault was stored', UNSIGNED, ['recovery_seed'], { publicKeys: KEYS, vaults: [SEED, PASSWORD] }, ['recoverySeed']],
    ['counts keys without signing keys as nothing new', UNSIGNED, BOTH, { publicKeys: { ...KEYS, ed25519PublicKey: undefined, mldsaPublicKey: undefined }, vaults: [PASSWORD] }, ['vaultPassword']],
  ])('%s', async (_name, profile, stored, body, mails) => {
    Object.assign(server, { profile, stored });
    expect(await save(body)).toBe(200);
    expect(server.saved).toEqual(body.vaults.map((entry) => entry.vaultType));
    expect(server.mails).toEqual(mails);
  });

  it.each(['x25519PublicKey', 'ed25519PublicKey'])('refuses another %s', async (key) => {
    Object.assign(server, { profile: FULL, stored: BOTH });
    expect(await save({ publicKeys: { ...KEYS, [key]: b64(32, 9) }, vaults: [PASSWORD] })).toBe(409);
    expect([server.keysWritten, server.saved]).toEqual([0, []]);
  });

  it.each([
    ['mlkemPublicKey', 1184],
    ['mldsaPublicKey', 1952],
  ])('refuses another %s', async (key, bytes) => {
    Object.assign(server, { profile: FULL, stored: BOTH });
    expect(await save({ publicKeys: { ...KEYS, [key]: b64(bytes, 9) }, vaults: [PASSWORD] })).toBe(409);
    expect([server.keysWritten, server.saved]).toEqual([0, []]);
  });

  it.each(['profiles', 'user_key_vaults'])('writes nothing when %s can’t be read', async (table) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Object.assign(server, { failing: table, profile: FULL, stored: BOTH });
    expect(await save({ publicKeys: KEYS, vaults: [PASSWORD] })).toBe(500);
    expect([server.keysWritten, server.saved]).toEqual([0, []]);
    expect(log.mock.calls.flat()).toContain('57014');
  });
});
