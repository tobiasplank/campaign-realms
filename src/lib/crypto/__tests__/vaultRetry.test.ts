/** Setting up the vault again after the first answer got lost: the stored vault goes on, with the words that open it */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createIdentity, loadIdentityState, recoverIdentityWithSeed, renewRecoverySeed, unlockIdentity } from '../identity';
import { cryptoMemoryStore } from '../memoryStore';
import { objectWith } from '../../validate';

const USER = '0193a1b2-0000-7000-8000-0000000000ab';
const PASSWORD = 'a long vault password';

/** The vault route in small: one identity per account, a second one is refused */
function server() {
  const state: { stored: Record<string, unknown> | null; loseAnswer: boolean } = { stored: null, loseAnswer: false };
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method !== 'POST') {
      const vaults = (state.stored?.vaults ?? []) as { vaultType: string; encryptedPrivateKey: string; kdfSalt: string; iterations?: number }[];
      return Response.json({
        success: true,
        publicKeys: state.stored?.publicKeys ?? null,
        vaults: vaults.map((vault) => ({ vault_type: vault.vaultType, encrypted_private_key: vault.encryptedPrivateKey, kdf_salt: vault.kdfSalt, kdf_iterations: vault.iterations ?? null })),
      });
    }
    const body = objectWith(JSON.parse(String(init.body)), ['publicKeys', 'vaults']);
    const keys = JSON.stringify(body?.publicKeys);
    if (state.stored && JSON.stringify(state.stored.publicKeys) !== keys) return Response.json({ success: false, error: 'exists' }, { status: 409 });
    // As the database does: only the vaults that were sent are replaced
    const sent = (body?.vaults ?? []) as { vaultType: string }[];
    const kept = ((state.stored?.vaults ?? []) as { vaultType: string }[]).filter((vault) => !sent.some((next) => next.vaultType === vault.vaultType));
    state.stored = body && { ...body, vaults: [...kept, ...sent] };
    if (state.loseAnswer) throw new TypeError('Failed to fetch');
    return Response.json({ success: true });
  });
  return state;
}

beforeEach(() => cryptoMemoryStore.lock());
afterEach(() => {
  cryptoMemoryStore.lock();
  vi.unstubAllGlobals();
});

it('goes on with the vault whose answer got lost, and shows the words that open it', async () => {
  const state = server();
  state.loseAnswer = true;
  await expect(createIdentity(USER, PASSWORD)).rejects.toThrow('Failed to fetch');
  state.loseAnswer = false;
  const { identity, mnemonic } = await createIdentity(USER, PASSWORD);
  expect(identity.publicKeys).toEqual(state.stored?.publicKeys);
  expect(mnemonic?.split(' ')).toHaveLength(12);

  cryptoMemoryStore.lock();
  const locked = await loadIdentityState(USER);
  if (locked.state !== 'locked') throw new Error('expected a locked vault');
  expect((await recoverIdentityWithSeed(USER, mnemonic ?? '', 'another vault password', locked)).publicKeys).toEqual(identity.publicKeys);
}, 60_000);

it('shows no words when they were renewed elsewhere before the second attempt', async () => {
  const state = server();
  state.loseAnswer = true;
  await expect(createIdentity(USER, PASSWORD)).rejects.toThrow('Failed to fetch');
  state.loseAnswer = false;
  // Another device unlocks the stored vault and renews the words
  const locked = await loadIdentityState(USER);
  if (locked.state !== 'locked') throw new Error('expected a locked vault');
  await renewRecoverySeed(await unlockIdentity(USER, PASSWORD, locked));
  cryptoMemoryStore.lock();
  const { identity, mnemonic } = await createIdentity(USER, PASSWORD);
  expect([identity.publicKeys.x25519PublicKey, mnemonic]).toEqual([locked.publicKeys.x25519PublicKey, null]);
}, 60_000);

it('says so when the stored vault has another password, and shows no words of a vault from another device', async () => {
  const state = server();
  await createIdentity(USER, PASSWORD);
  const { stored } = state;
  cryptoMemoryStore.lock();
  await expect(createIdentity(USER, 'not the same password')).rejects.toMatchObject({ code: 'vault-exists' });
  expect((await createIdentity(USER, PASSWORD)).mnemonic).toBeNull();
  expect(state.stored).toBe(stored);
}, 60_000);
