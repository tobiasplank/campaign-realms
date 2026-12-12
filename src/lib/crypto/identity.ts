/**
 * The user's cryptographic identity in the browser: hybrid KEM keys (for
 * wrapping section keys) and hybrid signing keys (for signing sections).
 *
 * Private keys live only in the vaults (`user_key_vaults`, encrypted with
 * the vault password and the recovery seed) and, once unlocked, in memory
 * and the tab session (identitySession.ts). The server stores ciphertext and
 * public keys only.
 */
import { cryptoMemoryStore } from './memoryStore';
import { clearIdentitySession, restoreIdentitySession, saveIdentitySession } from './identitySession';
import { createNewIdentityVault, ensureSigningKeys, reencryptPasswordVault, unlockVaultWithPassword, unlockVaultWithRecoverySeed } from './vault';
import { signingPublicKeysFromPrivate } from './signing';
import type { HybridPrivateKeys, HybridPublicKeys, SigningPrivateKeys, SigningPublicKeys } from './types';

const VAULT_URL = '/api/crypto/vault';
const PASSWORD_VAULT = 'password_argon2id';
const RECOVERY_VAULT = 'recovery_seed';
export const MIN_VAULT_PASSWORD_LENGTH = 10;

interface VaultRow {
  vault_type: string;
  encrypted_private_key: string;
  kdf_salt: string;
  kdf_iterations: number | null;
}

export type IdentityState =
  | { state: 'missing' }
  | { state: 'locked'; publicKeys: HybridPublicKeys; passwordVault: VaultRow | null; recoveryVault: VaultRow | null }
  | { state: 'unlocked'; identity: Identity };

export interface Identity {
  userId: string;
  publicKeys: HybridPublicKeys & SigningPublicKeys;
  privateKeys: HybridPrivateKeys;
  signingKeys: SigningPrivateKeys;
}

export class IdentityError extends Error {
  readonly code: 'request-failed' | 'wrong-password' | 'no-password-vault' | 'wrong-seed' | 'no-recovery-vault';

  constructor(code: IdentityError['code']) {
    super(`Identity: ${code}`);
    this.code = code;
  }
}

function currentIdentity(userId: string): Identity | null {
  if (!cryptoMemoryStore.isUnlocked()) return null;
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

async function postVault(body: unknown): Promise<void> {
  const response = await fetch(VAULT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new IdentityError('request-failed');
}

/** Memory, then the tab session, then the server */
export async function loadIdentityState(userId: string): Promise<IdentityState> {
  const unlocked = currentIdentity(userId);
  if (unlocked) return { state: 'unlocked', identity: unlocked };
  if (await restoreIdentitySession(userId)) {
    const restored = currentIdentity(userId);
    if (restored) return { state: 'unlocked', identity: restored };
  }

  const response = await fetch(VAULT_URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new IdentityError('request-failed');
  const body = (await response.json()) as { publicKeys: HybridPublicKeys | null; vaults: VaultRow[] };
  if (!body.publicKeys) return { state: 'missing' };
  return {
    state: 'locked',
    publicKeys: body.publicKeys,
    passwordVault: body.vaults.find((vault) => vault.vault_type === PASSWORD_VAULT) ?? null,
    recoveryVault: body.vaults.find((vault) => vault.vault_type === RECOVERY_VAULT) ?? null,
  };
}

/**
 * Creates the identity with a password vault and a recovery seed vault.
 * Returns the identity and the 12-word recovery seed, which the user must
 * write down: it is shown once and never stored in plaintext.
 */
export async function createIdentity(userId: string, password: string): Promise<{ identity: Identity; mnemonic: string }> {
  const bundle = await createNewIdentityVault(password);
  const publicKeys = { ...bundle.publicKeys, keyVersion: 1 };
  await postVault({
    publicKeys,
    vaults: [
      { vaultType: PASSWORD_VAULT, ...bundle.passwordVault },
      {
        vaultType: RECOVERY_VAULT,
        encryptedPrivateKey: bundle.recoveryVault.encryptedPrivateKey,
        kdfSalt: bundle.recoveryVault.kdfSalt,
        iterations: bundle.recoveryVault.iterations,
      },
    ],
  });
  // The private keys are in the password vault; decrypting it once proves the upload is usable.
  const privateKeys = await unlockVaultWithPassword(userId, password, bundle.passwordVault, publicKeys);
  await saveIdentitySession(userId, privateKeys, publicKeys);
  const identity = currentIdentity(userId);
  if (!identity) throw new IdentityError('request-failed');
  return { identity, mnemonic: bundle.recoveryVault.mnemonic };
}

export async function unlockIdentity(
  userId: string,
  password: string,
  state: Extract<IdentityState, { state: 'locked' }>,
): Promise<Identity> {
  if (!state.passwordVault) throw new IdentityError('no-password-vault');
  let privateKeys: HybridPrivateKeys;
  try {
    privateKeys = await unlockVaultWithPassword(
      userId,
      password,
      {
        encryptedPrivateKey: state.passwordVault.encrypted_private_key,
        kdfSalt: state.passwordVault.kdf_salt,
        iterations: state.passwordVault.kdf_iterations ?? undefined,
      },
      state.publicKeys,
    );
  } catch {
    throw new IdentityError('wrong-password');
  }

  let publicKeys = state.publicKeys;
  // Vaults from before the signing keys existed get them now (password vault only).
  const upgrade = ensureSigningKeys(privateKeys);
  if (upgrade) {
    privateKeys = upgrade.privateKeys;
    publicKeys = { ...publicKeys, ...upgrade.signingPublicKeys };
    const passwordVault = await reencryptPasswordVault(password, privateKeys);
    await postVault({ publicKeys, vaults: [{ vaultType: PASSWORD_VAULT, ...passwordVault }] });
    cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);
  }

  await saveIdentitySession(userId, privateKeys, publicKeys);
  const identity = currentIdentity(userId);
  if (!identity) throw new IdentityError('request-failed');
  return identity;
}

/**
 * Forgotten vault password: unlocks with the recovery seed and sets a new
 * vault password. Everything happens in the browser; the seed and the new
 * password never leave it (only the re-encrypted password vault is stored).
 */
export async function recoverIdentityWithSeed(
  userId: string,
  mnemonic: string,
  newPassword: string,
  state: Extract<IdentityState, { state: 'locked' }>,
): Promise<Identity> {
  if (!state.recoveryVault) throw new IdentityError('no-recovery-vault');
  let privateKeys: HybridPrivateKeys;
  try {
    privateKeys = await unlockVaultWithRecoverySeed(
      userId,
      mnemonic.trim().toLowerCase().split(/\s+/).join(' '),
      { encryptedPrivateKey: state.recoveryVault.encrypted_private_key, kdfSalt: state.recoveryVault.kdf_salt },
      state.publicKeys,
    );
  } catch {
    throw new IdentityError('wrong-seed');
  }

  let publicKeys = state.publicKeys;
  const upgrade = ensureSigningKeys(privateKeys);
  if (upgrade) {
    privateKeys = upgrade.privateKeys;
    publicKeys = { ...publicKeys, ...upgrade.signingPublicKeys };
  }
  // Only the password vault is replaced; the seed vault stays valid. Keys
  // added by the signing upgrade live in the password vault only (as in
  // unlockIdentity).
  const passwordVault = await reencryptPasswordVault(newPassword, privateKeys);
  await postVault({ publicKeys, vaults: [{ vaultType: PASSWORD_VAULT, ...passwordVault }] });
  cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);

  await saveIdentitySession(userId, privateKeys, publicKeys);
  const identity = currentIdentity(userId);
  if (!identity) throw new IdentityError('request-failed');
  return identity;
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
  if (!privateKeys.ed25519PrivateKey || !privateKeys.mldsaSecretKey) return false;
  const derived = signingPublicKeysFromPrivate({ ed25519PrivateKey: privateKeys.ed25519PrivateKey, mldsaSecretKey: privateKeys.mldsaSecretKey });
  if (derived.ed25519PublicKey !== publicKeys.ed25519PublicKey || derived.mldsaPublicKey !== publicKeys.mldsaPublicKey) return false;
  cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);
  await saveIdentitySession(userId, privateKeys, publicKeys);
  return true;
}

export async function lockIdentity(): Promise<void> {
  cryptoMemoryStore.lock();
  await clearIdentitySession();
}
