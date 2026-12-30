/** Setting up the vault again after the first answer got lost: the stored vault goes on, with the words that open it */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadIdentityState } from '../identity';
import { changeVaultPassword, createIdentity, recoverIdentityWithSeed, renewRecoverySeed, unlockIdentity } from '../vaultActions';
import { cryptoMemoryStore } from '../memoryStore';
import { objectWith } from '../../validate';

const USER = '0193a1b2-0000-7000-8000-0000000000ab';
const PASSWORD = 'a long vault password';

/** The vault route in small: one identity per account, a second one is refused */
function server() {
  const state: { stored: Record<string, unknown> | null; loseAnswer: boolean; needsCode: boolean } = { stored: null, loseAnswer: false, needsCode: false };
  vi.stubGlobal('fetch', async (_url: unknown, init?: RequestInit) => {
    if (init?.method !== 'POST') {
      const vaults = (state.stored?.vaults ?? []) as { vaultType: string; encryptedPrivateKey: string; kdfSalt: string; iterations?: number }[];
      return Response.json({
        success: true,
        publicKeys: state.stored?.publicKeys ?? null,
        usedPasswords: state.stored?.usedPasswords ?? null,
        vaults: vaults.map((vault) => ({ vault_type: vault.vaultType, encrypted_private_key: vault.encryptedPrivateKey, kdf_salt: vault.kdfSalt, kdf_iterations: vault.iterations ?? null })),
      });
    }
    const body = objectWith(JSON.parse(String(init.body)), ['publicKeys', 'vaults', 'usedPasswords']);
    if (state.stored && !body?.publicKeys && !body?.vaults) {
      state.stored.usedPasswords ??= body?.usedPasswords;
      return Response.json({ success: true });
    }
    if (state.stored && state.needsCode) return Response.json({ success: false, code: 'mfaRequired', error: 'code' }, { status: 401 });
    const keys = JSON.stringify(body?.publicKeys);
    if (state.stored && JSON.stringify(state.stored.publicKeys) !== keys) return Response.json({ success: false, error: 'exists' }, { status: 409 });
    // As the database does: only the vaults that were sent are replaced
    const sent = (body?.vaults ?? []) as { vaultType: string }[];
    const kept = ((state.stored?.vaults ?? []) as { vaultType: string }[]).filter((vault) => !sent.some((next) => next.vaultType === vault.vaultType));
    state.stored = body && { usedPasswords: state.stored?.usedPasswords, ...body, vaults: [...kept, ...sent] };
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

it('takes none of the earlier vault passwords again, and asks for a code before another one', async () => {
  const state = server();
  const { mnemonic } = await createIdentity(USER, PASSWORD);
  const locked = async () => {
    cryptoMemoryStore.lock();
    const next = await loadIdentityState(USER);
    if (next.state !== 'locked') throw new Error('expected a locked vault');
    return next;
  };
  const recover = async (password: string) => recoverIdentityWithSeed(USER, mnemonic ?? '', password, await locked());
  await expect(recover(PASSWORD)).rejects.toMatchObject({ code: 'password-used' });
  state.needsCode = true;
  await expect(recover('another vault password')).rejects.toMatchObject({ code: 'code-needed' });
  state.needsCode = false;
  await recover('another vault password');
  await expect(recover(PASSWORD)).rejects.toMatchObject({ code: 'password-used' });
  await expect(recover('another vault password')).rejects.toMatchObject({ code: 'password-used' });
}, 60_000);

it('begins the list of a vault from before it with the password that opens it', async () => {
  const state = server();
  await createIdentity(USER, PASSWORD);
  if (state.stored) state.stored.usedPasswords = null;
  cryptoMemoryStore.lock();
  const locked = await loadIdentityState(USER);
  if (locked.state !== 'locked') throw new Error('expected a locked vault');
  await unlockIdentity(USER, PASSWORD, locked);
  expect(state.stored?.usedPasswords).toEqual(expect.stringContaining('ciphertext'));
  expect(JSON.stringify(state.stored)).not.toContain(PASSWORD);
}, 60_000);

it('changes the vault password of an open vault, only with the present one and to one not used before', async () => {
  const state = server();
  const { identity, mnemonic } = await createIdentity(USER, PASSWORD);
  // A vault from before the list
  if (state.stored) state.stored.usedPasswords = null;
  await expect(changeVaultPassword(identity, 'not the same password', 'another vault password')).rejects.toMatchObject({ code: 'wrong-password' });
  await expect(changeVaultPassword(identity, PASSWORD, PASSWORD)).rejects.toMatchObject({ code: 'password-used' });
  state.needsCode = true;
  await expect(changeVaultPassword(identity, PASSWORD, 'another vault password')).rejects.toMatchObject({ code: 'code-needed' });
  state.needsCode = false;
  await changeVaultPassword(identity, PASSWORD, 'another vault password');
  await expect(changeVaultPassword(identity, 'another vault password', PASSWORD)).rejects.toMatchObject({ code: 'password-used' });

  const locked = async () => {
    cryptoMemoryStore.lock();
    const next = await loadIdentityState(USER);
    if (next.state !== 'locked') throw new Error('expected a locked vault');
    return next;
  };
  await expect(unlockIdentity(USER, PASSWORD, await locked())).rejects.toMatchObject({ code: 'wrong-password' });
  expect((await unlockIdentity(USER, 'another vault password', await locked())).publicKeys).toEqual(identity.publicKeys);
  // The words for emergencies still open it
  expect((await recoverIdentityWithSeed(USER, mnemonic ?? '', 'a third vault password', await locked())).publicKeys).toEqual(identity.publicKeys);
}, 60_000);
