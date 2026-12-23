/**
 * Key vault lifecycle: encrypts the hybrid private identity keys with a key
 * derived from the vault password (Argon2id) and with one derived from the
 * BIP-39 recovery seed. Wire format and limits: vaultWire.ts.
 */

import { decryptJson, encryptJson } from './aes';
import { parseHybridPrivateKeys, parseVaultEnvelope } from './vaultWire';
import { base64ToBytes, bytesToBase64 } from './encoding';
import {
  generateHybridKeypair,
  serializePrivateKeys,
  serializePublicKeys,
} from './hybridKem';
import { deriveLegacyVaultKey, deriveVaultKeyArgon2id, KdfUnavailableError } from './vaultKdf';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys, signingPublicKeysFromPrivate } from './signing';
import { cryptoMemoryStore } from './memoryStore';
import type {
  HybridKeypair,
  HybridPrivateKeys,
  HybridPublicKeys,
  SigningPublicKeys,
} from './types';

export interface GeneratedVaultBundle {
  hybridKeypair: HybridKeypair;
  publicKeys: HybridPublicKeys;
  passwordVault: {
    encryptedPrivateKey: string;
    kdfSalt: string;
    iterations: number;
  };
  recoveryVault: {
    encryptedPrivateKey: string;
    kdfSalt: string;
    iterations: number;
    mnemonic: string;
  };
}

/**
 * Initializes a new cryptographic identity and produces password and recovery-seed vaults
 */
export async function createNewIdentityVault(
  password: string,
  iterations: number = 3
): Promise<GeneratedVaultBundle> {
  const hybridKeypair = generateHybridKeypair();
  const signingKeypair = generateSigningKeypair();
  const publicKeys: HybridPublicKeys = {
    ...serializePublicKeys(hybridKeypair),
    ...serializeSigningPublicKeys(signingKeypair),
  };
  const privateKeys: HybridPrivateKeys = {
    ...serializePrivateKeys(hybridKeypair),
    ...serializeSigningPrivateKeys(signingKeypair),
  };

  // 1. Password Vault (Argon2id)
  const passwordSalt = crypto.getRandomValues(new Uint8Array(32));
  const passwordVaultKey = await deriveVaultKeyArgon2id(password, passwordSalt, iterations);
  const encryptedByPassword = await encryptJson(passwordVaultKey, privateKeys);

  // 2. Recovery Seed Vault (BIP-39 Mnemonic)
  const { deriveVaultKeyFromMnemonic, generateRecoveryMnemonic } = await import('./recoverySeed');
  const mnemonic = generateRecoveryMnemonic(128); // 12 words
  const recoverySalt = crypto.getRandomValues(new Uint8Array(32));
  const recoveryVaultKey = await deriveVaultKeyFromMnemonic(mnemonic, '', recoverySalt);
  const encryptedByRecovery = await encryptJson(recoveryVaultKey, privateKeys);

  return {
    hybridKeypair,
    publicKeys,
    passwordVault: {
      encryptedPrivateKey: JSON.stringify(encryptedByPassword),
      kdfSalt: bytesToBase64(passwordSalt),
      iterations,
    },
    recoveryVault: {
      encryptedPrivateKey: JSON.stringify(encryptedByRecovery),
      kdfSalt: bytesToBase64(recoverySalt),
      iterations: 1,
      mnemonic,
    },
  };
}

/** Opens a stored vault envelope; a damaged envelope or key set fails like a wrong password */
export async function openVaultRecord(vaultKey: Uint8Array | CryptoKey, encryptedPrivateKey: string): Promise<HybridPrivateKeys> {
  const payload = parseVaultEnvelope(encryptedPrivateKey);
  if (!payload) throw new Error('vault envelope malformed');
  const privateKeys = parseHybridPrivateKeys(await decryptJson(vaultKey, payload));
  if (!privateKeys) throw new Error('vault keys malformed');
  return privateKeys;
}

/**
 * Opens the password vault. `legacy` marks a vault from a device where
 * Argon2id failed before 2026-12-23 (stored with a PBKDF2 key): the caller
 * writes it again. Without Argon2id a vault that isn't legacy can't be opened
 * and the error says so, instead of calling the password wrong.
 */
export async function openPasswordVault(
  password: string,
  vaultRecord: { encryptedPrivateKey: string; kdfSalt: string; iterations?: number }
): Promise<{ privateKeys: HybridPrivateKeys; legacy: boolean }> {
  const salt = base64ToBytes(vaultRecord.kdfSalt);
  let failure: unknown;
  try {
    const vaultKey = await deriveVaultKeyArgon2id(password, salt, vaultRecord.iterations ?? 3);
    return { privateKeys: await openVaultRecord(vaultKey, vaultRecord.encryptedPrivateKey), legacy: false };
  } catch (err) {
    failure = err;
  }
  try {
    return { privateKeys: await openVaultRecord(await deriveLegacyVaultKey(password, salt), vaultRecord.encryptedPrivateKey), legacy: true };
  } catch {
    throw failure;
  }
}

/** Whether an error says that this device can't derive vault keys */
export const isKdfUnavailable = (err: unknown): boolean => err instanceof KdfUnavailableError;

/**
 * Unlocks the Identity Vault using the vault password
 */
export async function unlockVaultWithPassword(
  userId: string,
  password: string,
  vaultRecord: {
    encryptedPrivateKey: string;
    kdfSalt: string;
    iterations?: number;
  },
  publicKeys: HybridPublicKeys
): Promise<{ privateKeys: HybridPrivateKeys; legacy: boolean }> {
  const opened = await openPasswordVault(password, vaultRecord);
  cryptoMemoryStore.setIdentity(userId, opened.privateKeys, publicKeys);
  return opened;
}

/**
 * Unlocks the Identity Vault using the 12-word BIP-39 recovery seed
 */
export async function unlockVaultWithRecoverySeed(
  userId: string,
  mnemonic: string,
  vaultRecord: {
    encryptedPrivateKey: string;
    kdfSalt: string;
  },
  publicKeys: HybridPublicKeys
): Promise<HybridPrivateKeys> {
  const salt = base64ToBytes(vaultRecord.kdfSalt);
  const { deriveVaultKeyFromMnemonic } = await import('./recoverySeed');
  const vaultKey = await deriveVaultKeyFromMnemonic(mnemonic, '', salt);

  const privateKeys = await openVaultRecord(vaultKey, vaultRecord.encryptedPrivateKey);

  cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);
  return privateKeys;
}

/**
 * Re-encrypts the identity vault with a new password (e.g. during password change)
 */
export async function reencryptPasswordVault(
  newPassword: string,
  privateKeys: HybridPrivateKeys,
  iterations: number = 3
): Promise<{
  encryptedPrivateKey: string;
  kdfSalt: string;
  iterations: number;
}> {
  const newSalt = crypto.getRandomValues(new Uint8Array(32));
  const newVaultKey = await deriveVaultKeyArgon2id(newPassword, newSalt, iterations);
  const encrypted = await encryptJson(newVaultKey, privateKeys);

  return {
    encryptedPrivateKey: JSON.stringify(encrypted),
    kdfSalt: bytesToBase64(newSalt),
    iterations,
  };
}

/**
 * Adds a hybrid signing keypair to private keys from a vault created before
 * signing keys existed. Returns `null` if the keys already have one. The
 * caller re-encrypts every vault with the returned private keys and stores
 * the returned public keys in `profiles` (see /api/crypto/vault).
 */
export function ensureSigningKeys(
  privateKeys: HybridPrivateKeys
): { privateKeys: HybridPrivateKeys; signingPublicKeys: SigningPublicKeys } | null {
  if (privateKeys.ed25519PrivateKey && privateKeys.mldsaSecretKey) return null;
  const keypair = generateSigningKeypair();
  return {
    privateKeys: { ...privateKeys, ...serializeSigningPrivateKeys(keypair) },
    signingPublicKeys: serializeSigningPublicKeys(keypair),
  };
}

/**
 * Encrypts the private keys into the recovery seed vault (new salt). Needs
 * the 12 words in the browser: during a recovery, or for a new seed
 * (`renewRecoverySeed`).
 */
export async function reencryptRecoveryVault(
  mnemonic: string,
  privateKeys: HybridPrivateKeys
): Promise<{ encryptedPrivateKey: string; kdfSalt: string; iterations: number }> {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const { deriveVaultKeyFromMnemonic } = await import('./recoverySeed');
  const vaultKey = await deriveVaultKeyFromMnemonic(mnemonic, '', salt);
  const encrypted = await encryptJson(vaultKey, privateKeys);
  return { encryptedPrivateKey: JSON.stringify(encrypted), kdfSalt: bytesToBase64(salt), iterations: 1 };
}

/** Whether the private signing keys belong to the stored public signing keys */
export function signingKeysMatch(privateKeys: HybridPrivateKeys, publicKeys: HybridPublicKeys): boolean {
  if (!privateKeys.ed25519PrivateKey || !privateKeys.mldsaSecretKey) return false;
  const derived = signingPublicKeysFromPrivate({ ed25519PrivateKey: privateKeys.ed25519PrivateKey, mldsaSecretKey: privateKeys.mldsaSecretKey });
  return derived.ed25519PublicKey === publicKeys.ed25519PublicKey && derived.mldsaPublicKey === publicKeys.mldsaPublicKey;
}

export type SeedRecoveryPlan =
  /** The seed vault holds every key the account uses */
  | { kind: 'complete' }
  /** Seed vault and account predate signing keys: add them and rewrite both vaults */
  | { kind: 'upgrade'; privateKeys: HybridPrivateKeys; signingPublicKeys: SigningPublicKeys }
  /**
   * The seed vault predates signing keys the account already has (they were
   * added on a password unlock and live in the password vault only). The
   * server refuses to replace signing keys, and new ones would break every
   * signature made so far, so the seed can't restore this account.
   */
  | { kind: 'outdated' }
  /** The vault's signing keys don't belong to this account */
  | { kind: 'mismatch' };

/** What a recovery with the keys from the seed vault has to do */
export function planSeedRecovery(privateKeys: HybridPrivateKeys, publicKeys: HybridPublicKeys): SeedRecoveryPlan {
  const accountHasSigning = Boolean(publicKeys.ed25519PublicKey || publicKeys.mldsaPublicKey);
  const upgrade = ensureSigningKeys(privateKeys);
  if (upgrade) return accountHasSigning ? { kind: 'outdated' } : { kind: 'upgrade', ...upgrade };
  // The account lacks the public half (shouldn't happen): store it now
  if (!accountHasSigning) {
    const signing = { ed25519PrivateKey: privateKeys.ed25519PrivateKey as string, mldsaSecretKey: privateKeys.mldsaSecretKey as string };
    return { kind: 'upgrade', privateKeys, signingPublicKeys: signingPublicKeysFromPrivate(signing) };
  }
  return signingKeysMatch(privateKeys, publicKeys) ? { kind: 'complete' } : { kind: 'mismatch' };
}
