/**
 * User Identity Key Vault Lifecycle Management
 * Encrypts and stores the hybrid private identity keys using:
 * 1. Argon2id derived from the user's password
 * 2. BIP-39 Recovery Seed derived key
 * 3. WebAuthn PRF Passkey extension
 */

import { decryptJson, encryptJson } from './aes';
import { base64ToBytes, bytesToBase64 } from './encoding';
import {
  generateHybridKeypair,
  serializePrivateKeys,
  serializePublicKeys,
} from './hybridKem';
import { deriveVaultKeyArgon2id } from './kdf';
import { generateSigningKeypair, serializeSigningPrivateKeys, serializeSigningPublicKeys } from './signing';
import { cryptoMemoryStore } from './memoryStore';
import { deriveVaultKeyFromMnemonic, generateRecoveryMnemonic } from './recoverySeed';
import type {
  AesEncryptedPayload,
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

/**
 * Unlocks the Identity Vault using the user's login password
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
): Promise<HybridPrivateKeys> {
  const salt = base64ToBytes(vaultRecord.kdfSalt);
  const iterations = vaultRecord.iterations ?? 3;
  const vaultKey = await deriveVaultKeyArgon2id(password, salt, iterations);

  const payload: AesEncryptedPayload = JSON.parse(vaultRecord.encryptedPrivateKey);
  const privateKeys = await decryptJson<HybridPrivateKeys>(vaultKey, payload);

  cryptoMemoryStore.setIdentity(userId, privateKeys, publicKeys);
  return privateKeys;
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
  const vaultKey = await deriveVaultKeyFromMnemonic(mnemonic, '', salt);

  const payload: AesEncryptedPayload = JSON.parse(vaultRecord.encryptedPrivateKey);
  const privateKeys = await decryptJson<HybridPrivateKeys>(vaultKey, payload);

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
