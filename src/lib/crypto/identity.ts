/**
 * The user's cryptographic identity in the browser: hybrid KEM keys (for
 * wrapping section keys) and hybrid signing keys (for signing sections).
 *
 * Private keys live only in the vaults (`user_key_vaults`, encrypted with
 * the vault password and the recovery seed) and, once unlocked, in memory
 * and the tab session (identitySession.ts). The server stores ciphertext and
 * public keys only.
 *
 * This file only reads, every page loads it; making, opening and changing a
 * vault stands in vaultActions.ts, which only the pages of these steps load.
 */
import { ACCOUNT_HEADER } from '../auth/accountGuard';
import { apiFetch } from '../api/request';
import { cryptoMemoryStore } from './memoryStore';
import { restoreIdentitySession } from './identitySession';
import { parseVaultResponse, PASSWORD_VAULT, RECOVERY_VAULT, type VaultRow } from './vaultWire';
import type { HybridPrivateKeys, HybridPublicKeys, SigningPrivateKeys, SigningPublicKeys } from './types';

export const VAULT_URL = '/api/crypto/vault';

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

/** What this page has unlocked */
export function currentIdentity(userId: string): Identity | null {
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

/** Memory, then the tab session, then the server */
export async function loadIdentityState(userId: string): Promise<IdentityState> {
  const unlocked = currentIdentity(userId);
  if (unlocked) return { state: 'unlocked', identity: unlocked };
  if (await restoreIdentitySession(userId)) {
    const restored = currentIdentity(userId);
    if (restored) return { state: 'unlocked', identity: restored };
  }

  return loadStoredVault(userId);
}

/** What the server holds, also while the keys are open here */
export async function loadStoredVault(userId: string): Promise<Exclude<IdentityState, { state: 'unlocked' }>> {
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
