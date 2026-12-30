/**
 * The user's cryptographic identity in the browser: hybrid KEM keys (for
 * wrapping section keys) and hybrid signing keys (for signing sections).
 *
 * Private keys live only in the vaults (`user_key_vaults`, encrypted with
 * the vault password and the recovery seed) and, once unlocked, in memory
 * and the tab session (identitySession.ts). The server stores ciphertext and
 * public keys only.
 */
import { ACCOUNT_HEADER } from '../auth/accountGuard';
import { readAnswer } from '../api/client';
import { apiFetch } from '../api/request';
import { cryptoMemoryStore } from './memoryStore';
import { noteSeedUnconfirmed } from './seedConfirmed';
import { restoreIdentitySession, saveIdentitySession } from './identitySession';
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
import { parseVaultResponse, PASSWORD_VAULT, RECOVERY_VAULT, type VaultRow } from './vaultWire';
import { serializePrivateKeys } from './hybridKem';
import type { HybridPrivateKeys, HybridPublicKeys, SigningPrivateKeys, SigningPublicKeys } from './types';

const VAULT_URL = '/api/crypto/vault';

export type IdentityState =
  | { state: 'missing' }
  | { state: 'locked'; publicKeys: HybridPublicKeys; passwordVault: VaultRow | null; recoveryVault: VaultRow | null; usedPasswords: string | null }
  | { state: 'unlocked'; identity: Identity };

export interface Identity {
  userId: string;
  publicKeys: HybridPublicKeys & SigningPublicKeys;
  privateKeys: HybridPrivateKeys;
  signingKeys: SigningPrivateKeys;
}

export class IdentityError extends Error {
  readonly code: 'request-failed' | 'wrong-password' | 'no-password-vault' | 'wrong-seed' | 'no-recovery-vault' | 'seed-outdated' | 'device-unable' | 'vault-exists' | 'password-used' | 'code-needed';

  constructor(
    code: IdentityError['code'],
    /** The server's answer, where there was one */
    readonly status?: number,
  ) {
    super(`Identity: ${code}`);
    this.code = code;
  }
}

function currentIdentity(userId: string): Identity | null {
  if (!cryptoMemoryStore.isUnlocked() || cryptoMemoryStore.getUserId() !== userId) return null;
  const publicKeys = cryptoMemoryStore.getPublicKeys();
  const privateKeys = cryptoMemoryStore.getPrivateKeys();
  if (!publicKeys?.ed25519PublicKey || !publicKeys.mldsaPublicKey || !privateKeys.ed25519PrivateKey || !privateKeys.mldsaSecretKey) {
    return null;
  }
  return {
    userId,
    publicKeys: publicKeys as Identity['publicKeys'],
    privateKeys,
    signingKeys: { ed25519PrivateKey: privateKeys.ed25519PrivateKey, mldsaSecretKey: privateKeys.mldsaSecretKey },
  };
}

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

/** Memory, then the tab session, then the server */
export async function loadIdentityState(userId: string): Promise<IdentityState> {
  const unlocked = currentIdentity(userId);
  if (unlocked) return { state: 'unlocked', identity: unlocked };
  if (await restoreIdentitySession(userId)) {
    const restored = currentIdentity(userId);
    if (restored) return { state: 'unlocked', identity: restored };
  }

  const response = await apiFetch(VAULT_URL, { headers: { Accept: 'application/json', [ACCOUNT_HEADER]: userId } });
  if (!response.ok) throw new IdentityError('request-failed');
  const body = parseVaultResponse(await response.json().catch(() => null));
  if (!body) throw new IdentityError('request-failed');
  if (!body.publicKeys) return { state: 'missing' };
  return {
    state: 'locked',
    publicKeys: body.publicKeys,
    passwordVault: body.vaults.find((vault) => vault.vault_type === PASSWORD_VAULT) ?? null,
    recoveryVault: body.vaults.find((vault) => vault.vault_type === RECOVERY_VAULT) ?? null,
    usedPasswords: body.usedPasswords,
  };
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
