/**
 * POST /api/crypto/vault: whoever replaces a vault of their account is told by
 * mail, and nothing is replaced while the server can't see what is stored.
 */
import type { APIContext } from 'astro';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../../pages/api/crypto/vault';

const server = vi.hoisted(() => ({ stored: [] as { vault_type: string }[], failing: false, saved: [] as string[], mails: [] as string[] }));

vi.mock('../../mail/security', () => ({ sendSecurityMail: async (_user: unknown, kind: string) => void server.mails.push(kind) }));
vi.mock('../../supabase', () => ({
  createSupabaseServiceClient: () => null,
  createSupabaseServerClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'member' } } }) },
    from: () => ({
      select: () => ({ eq: async () => (server.failing ? { data: null, error: { code: '57014' } } : { data: server.stored, error: null }) }),
      upsert: async (row: { vault_type: string }) => {
        server.saved.push(row.vault_type);
        return { error: null };
      },
    }),
  }),
}));

const b64 = (bytes: number) => Buffer.from(new Uint8Array(bytes).fill(7)).toString('base64');
const vault = (vaultType: string, iterations: number) => ({ vaultType, encryptedPrivateKey: JSON.stringify({ ciphertext: b64(80), iv: b64(12) }), kdfSalt: b64(32), iterations });

async function save(...vaults: object[]) {
  const url = new URL('https://realm.example/api/crypto/vault');
  const request = new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vaults }) });
  const response = await POST({ locals: { locale: 'en' }, request, url } as unknown as APIContext);
  return { status: response.status, success: (await response.json()).success };
}

beforeEach(() => Object.assign(server, { stored: [], failing: false, saved: [], mails: [] }));
afterEach(() => vi.restoreAllMocks());

describe('replacing a vault', () => {
  it('tells the account what was replaced', async () => {
    server.stored = [{ vault_type: 'password_argon2id' }, { vault_type: 'recovery_seed' }];
    expect(await save(vault('password_argon2id', 3), vault('recovery_seed', 1))).toEqual({ status: 200, success: true });
    expect(server.mails).toEqual(['vaultPassword', 'recoverySeed']);
  });

  it('says nothing about a vault that is new', async () => {
    expect(await save(vault('recovery_seed', 1))).toEqual({ status: 200, success: true });
    expect([server.saved, server.mails]).toEqual([['recovery_seed'], []]);
  });

  it('stores nothing when the stored vaults can’t be read', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    server.failing = true;
    expect(await save(vault('password_argon2id', 3))).toEqual({ status: 500, success: false });
    expect(server.saved).toEqual([]);
    expect(log.mock.calls.flat()).toContain('57014');
  });
});
