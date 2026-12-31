/**
 * Making, opening and changing the vaults of an identity (identity.ts reads
 * it). Everything happens in the browser: the server gets ciphertext and
 * public keys only.
 */
import { ACCOUNT_HEADER } from '../auth/accountGuard';
import { readAnswer } from '../api/client';
import { apiFetch } from '../api/request';
import { serializePrivateKeys } from './hybridKem';
import { currentIdentity, IdentityError, loadIdentityState, loadStoredVault, VAULT_URL, type Identity, type IdentityState } from './identity';
import { saveIdentitySession } from './identitySession';
import { cryptoMemoryStore } from './memoryStore';
import { noteSeedUnconfirmed } from './seedConfirmed';
import { isUsedPassword, openUsedPasswords, sealUsedPasswords } from './usedPasswords';
import {
  createNewIdentityVault,
  ensureSigningKeys,
  isKdfUnavailable,
  openPasswordVault,
  planSeedRecovery,
  reencryptPasswordVault,
  reencryptRecoveryVault,
  signingKeysMatch,
  unlockVaultWithPassword,
  unlockVaultWithRecoverySeed,
} from './vault';
import { PASSWORD_VAULT, RECOVERY_VAULT } from './vaultWire';
import type { HybridPrivateKeys } from './types';

/** The unlock and set-up steps hold no keys yet, so the vault requests name the account of the page themselves */
async function postVault(userId: string, body: unknown): Promise<void> {
  const response = await apiFetch(VAULT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [ACCOUNT_HEADER]: userId },
    body: JSON.stringify(body),
  });
  if (response.ok) return;
  const code = (await readAnswer(response)).text('code');
  throw new IdentityError(code === 'mfaRequired' ? 'code-needed' : 'request-failed', response.status);
}

/** Names a device that can't derive vault keys; other errors pass */
function rethrowUnable(err: unknown): never {
  throw isKdfUnavailable(err) ? new IdentityError('device-unable') : err;
}

/** Words of the seed vaults this page sent without hearing whether they were stored, by `seedVaultMark`; they were never shown */
const unanswered = new Map<string, string>();

/** Names one seed vault: renewing the words keeps the keys and replaces the vault */
const seedVaultMark = (kdfSalt: string, encryptedPrivateKey: string): string => `${kdfSalt}:${encryptedPrivateKey}`;

/**
 * The vault the server already holds: from an attempt of this page whose
 * answer got lost, or from another device. An attempt's own words only count
 * while its seed vault is the stored one: they may have been renewed since.
 */
async function continueStored(userId: string, password: string): Promise<{ identity: Identity; mnemonic: string | null }> {
  const state = await loadIdentityState(userId);
  if (state.state !== 'locked') throw new IdentityError('request-failed');
  const { recoveryVault } = state;
  const mnemonic = (recoveryVault && unanswered.get(seedVaultMark(recoveryVault.kdf_salt, recoveryVault.encrypted_private_key))) ?? null;
  try {
    return { identity: await unlockIdentity(userId, password, state), mnemonic };
  } catch (err) {
    throw err instanceof IdentityError && err.code === 'wrong-password' ? new IdentityError('vault-exists') : err;
  }
}

/**
 * Creates the identity with a password vault and a recovery seed vault.
 * Returns the identity and the 12-word recovery seed, which the user must
 * write down: it is shown once and never stored in plaintext. Null when the
 * words that open the stored vault are not known here (made or renewed on
 * another device).
 */
export async function createIdentity(userId: string, password: string): Promise<{ identity: Identity; mnemonic: string | null }> {
  const bundle = await createNewIdentityVault(password).catch(rethrowUnable);
  const publicKeys = { ...bundle.publicKeys, keyVersion: 1 };
  const usedPasswords = await sealUsedPasswords({ v: 1, passwords: [] }, password, serializePrivateKeys(bundle.hybridKeypair)).catch(rethrowUnable);
  const upload = {
    publicKeys,
    usedPasswords,
    vaults: [
      { vaultType: PASSWORD_VAULT, ...bundle.passwordVault },
      {
        vaultType: RECOVERY_VAULT,
        encryptedPrivateKey: bundle.recoveryVault.encryptedPrivateKey,
        kdfSalt: bundle.recoveryVault.kdfSalt,
        iterations: bundle.recoveryVault.iterations,
      },
    ],
  };
  unanswered.set(seedVaultMark(bundle.recoveryVault.kdfSalt, bundle.recoveryVault.encryptedPrivateKey), bundle.recoveryVault.mnemonic);
  noteSeedUnconfirmed(userId);
  try {
    await postVault(userId, upload);
  } catch (err) {
    if (!(err instanceof IdentityError) || err.status !== 409) throw err;
    const stored = await continueStored(userId, password);
    unanswered.clear();
    return stored;
  }
  // The private keys are in the password vault; decrypting it once proves the upload is usable.
  const { privateKeys } = await unlockVaultWithPassword(userId, password, bundle.passwordVault, publicKeys);
  await saveIdentitySession(userId, privateKeys, publicKeys);
  const identity = currentIdentity(userId);
  if (!identity) throw new IdentityError('request-failed');
  unanswered.clear();
  return { identity, mnemonic: bundle.recoveryVault.mnemonic };
}

export async function unlockIdentity(
  userId: string,
  password: string,
  state: Extract<IdentityState, { state: 'locked' }>,
): Promise<Identity> {
  if (!state.passwordVault) throw new IdentityError('no-password-vault');
  let privateKeys: HybridPrivateKeys;
  let legacy: boolean;
  try {
    ({ privateKeys, legacy } = await unlockVaultWithPassword(
      userId,
      password,
      {
        encryptedPrivateKey: state.passwordVault.encrypted_private_key,
        kdfSalt: state.passwordVault.kdf_salt,
        iterations: state.passwordVault.kdf_iterations ?? undefined,
      },
      state.publicKeys,
    ));
  } catch (err) {
    throw new IdentityError(isKdfUnavailable(err) ? 'device-unable' : 'wrong-password');
  }

  let publicKeys = state.publicKeys;
  // Vaults from before the signing keys existed get them now. Only the
  // password vault can be rewritten here (the seed vault needs the 12 words),
  // see recoverIdentityWithSeed for what that means for a later recovery.
  const upgrade = ensureSigningKeys(privateKeys);
  if (upgrade) {
    privateKeys = upgrade.privateKeys;
    publicKeys = { ...publicKeys, ...upgrade.signingPublicKeys };
    const passwordVault = await reencryptPasswordVault(password, privateKeys).catch(rethrowUnable);
    await postVault(userId, { publicKeys, vaults: [{ vaultType: PASSWORD_VAULT, ...passwordVault }] });
    cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);
  } else if (legacy) {
    // Written with the weak key of a device without Argon2id: stored again
    // with the right one. Where that still fails, the vault stays as it is.
    try {
      const passwordVault = await reencryptPasswordVault(password, privateKeys);
      await postVault(userId, { publicKeys, vaults: [{ vaultType: PASSWORD_VAULT, ...passwordVault }] });
    } catch (err) {
      console.warn('[identity] Renewing the vault failed:', err instanceof Error ? err.name : 'unknown');
    }
  }
  if (!state.usedPasswords) await enterFirstPassword(userId, password, privateKeys);

  await saveIdentitySession(userId, privateKeys, publicKeys);
  const identity = currentIdentity(userId);
  if (!identity) throw new IdentityError('request-failed');
  return identity;
}

/** A vault from before the list of earlier passwords: this one is the first on it. Without it the vault opens all the same */
async function enterFirstPassword(userId: string, password: string, privateKeys: HybridPrivateKeys): Promise<void> {
  try {
    await postVault(userId, { usedPasswords: await sealUsedPasswords({ v: 1, passwords: [] }, password, privateKeys) });
  } catch (err) {
    console.warn('[identity] Noting the vault password failed:', err instanceof Error ? err.name : 'unknown');
  }
}

/** Whether the vault opens with it now, or did with one of the last five */
async function wasVaultPassword(password: string, state: Extract<IdentityState, { state: 'locked' }>, used: Awaited<ReturnType<typeof openUsedPasswords>>): Promise<boolean> {
  if (await isUsedPassword(used, password)) return true;
  const vault = state.passwordVault;
  if (!vault) return false;
  return openPasswordVault(password, { encryptedPrivateKey: vault.encrypted_private_key, kdfSalt: vault.kdf_salt, iterations: vault.kdf_iterations ?? undefined }).then(
    () => true,
    () => false,
  );
}

/**
 * Forgotten vault password: unlocks with the recovery seed and sets a new
 * vault password. Everything happens in the browser; the seed and the new
 * password never leave it (only re-encrypted vaults are stored). Every vault
 * created since signing keys exist holds them in both vaults. A seed vault
 * from before that is rewritten with new signing keys when the account has
 * none yet; when the account already has them (added on a password unlock),
 * the seed can't restore them and recovery fails with `seed-outdated`.
 */
export async function recoverIdentityWithSeed(
  userId: string,
  mnemonic: string,
  newPassword: string,
  state: Extract<IdentityState, { state: 'locked' }>,
): Promise<Identity> {
  if (!state.recoveryVault) throw new IdentityError('no-recovery-vault');
  const words = mnemonic.trim().toLowerCase().split(/\s+/).join(' ');
  let privateKeys: HybridPrivateKeys;
  try {
    privateKeys = await unlockVaultWithRecoverySeed(
      userId,
      words,
      { encryptedPrivateKey: state.recoveryVault.encrypted_private_key, kdfSalt: state.recoveryVault.kdf_salt },
      state.publicKeys,
    );
  } catch {
    throw new IdentityError('wrong-seed');
  }

  let publicKeys = state.publicKeys;
  const plan = planSeedRecovery(privateKeys, publicKeys);
  if (plan.kind === 'outdated' || plan.kind === 'mismatch') {
    cryptoMemoryStore.lock();
    throw new IdentityError(plan.kind === 'outdated' ? 'seed-outdated' : 'wrong-seed');
  }
  const used = await openUsedPasswords(state.usedPasswords, privateKeys);
  if (await wasVaultPassword(newPassword, state, used).catch(rethrowUnable)) {
    cryptoMemoryStore.lock();
    throw new IdentityError('password-used');
  }
  const vaults: Array<Record<string, unknown>> = [];
  if (plan.kind === 'upgrade') {
    // Seed vault and account predate signing keys: both vaults get them, so
    // the seed keeps restoring every key the account uses
    privateKeys = plan.privateKeys;
    publicKeys = { ...publicKeys, ...plan.signingPublicKeys };
    vaults.push({ vaultType: RECOVERY_VAULT, ...(await reencryptRecoveryVault(words, privateKeys)) });
  }
  vaults.push({ vaultType: PASSWORD_VAULT, ...(await reencryptPasswordVault(newPassword, privateKeys).catch(rethrowUnable)) });
  await postVault(userId, { publicKeys, vaults, usedPasswords: await sealUsedPasswords(used, newPassword, privateKeys).catch(rethrowUnable) });
  cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);

  await saveIdentitySession(userId, privateKeys, publicKeys);
  const identity = currentIdentity(userId);
  if (!identity) throw new IdentityError('request-failed');
  return identity;
}

/**
 * A new vault password for an unlocked identity. The keys lie open in the
 * browser already, the present password only proves that its owner sits
 * there. The keys and the words for emergencies stay the same.
 */
export async function changeVaultPassword(identity: Identity, current: string, next: string): Promise<void> {
  const stored = await loadStoredVault(identity.userId);
  const vault = stored.state === 'locked' ? stored.passwordVault : null;
  if (stored.state !== 'locked' || !vault) throw new IdentityError('no-password-vault');
  try {
    await openPasswordVault(current, { encryptedPrivateKey: vault.encrypted_private_key, kdfSalt: vault.kdf_salt, iterations: vault.kdf_iterations ?? undefined });
  } catch (err) {
    throw new IdentityError(isKdfUnavailable(err) ? 'device-unable' : 'wrong-password');
  }
  const keys = identity.privateKeys;
  let used = await openUsedPasswords(stored.usedPasswords, keys);
  if (next === current || (await isUsedPassword(used, next).catch(rethrowUnable))) throw new IdentityError('password-used');
  // A vault from before the list: the password it had until now is the first on it
  if (used.passwords.length === 0) used = await openUsedPasswords(await sealUsedPasswords(used, current, keys).catch(rethrowUnable), keys);
  const passwordVault = await reencryptPasswordVault(next, keys).catch(rethrowUnable);
  await postVault(identity.userId, {
    publicKeys: identity.publicKeys,
    vaults: [{ vaultType: PASSWORD_VAULT, ...passwordVault }],
    usedPasswords: await sealUsedPasswords(used, next, keys).catch(rethrowUnable),
  });
}

/**
 * Replaces the recovery seed of an unlocked identity: a new 12-word seed
 * re-encrypts the private keys into the seed vault, the old seed stops
 * working. Returns the new words, which the user must write down; they are
 * shown once and never leave the browser.
 */
export async function renewRecoverySeed(identity: Identity): Promise<string> {
  const { generateRecoveryMnemonic } = await import('./recoverySeed');
  const mnemonic = generateRecoveryMnemonic(128);
  const recoveryVault = await reencryptRecoveryVault(mnemonic, identity.privateKeys);
  await postVault(identity.userId, { publicKeys: identity.publicKeys, vaults: [{ vaultType: RECOVERY_VAULT, ...recoveryVault }] });
  return mnemonic;
}

/**
 * After the login password reset with the seed: keeps the keys the browser
 * already opened, so the vault needs no second unlock. Only when they match
 * the stored public keys (older seed vaults lack the signing keys; those
 * accounts unlock with the vault password as usual).
 */
export async function adoptRecoveredKeys(userId: string, privateKeys: HybridPrivateKeys): Promise<boolean> {
  const state = await loadIdentityState(userId).catch(() => null);
  if (state?.state === 'unlocked') return true;
  if (state?.state !== 'locked') return false;
  const { publicKeys } = state;
  if (!signingKeysMatch(privateKeys, publicKeys)) return false;
  cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);
  await saveIdentitySession(userId, privateKeys, publicKeys);
  return true;
}
