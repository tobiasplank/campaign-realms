/**
 * Wire format of `/api/crypto/vault` (audit WP-04, F-A2-3): strict parsers
 * for what the browser uploads (public keys, the two key vaults) and for
 * what the server answers. Server and browser use the same checks; the
 * database repeats the size and format limits as check constraints.
 */
import type { AesEncryptedPayload, HybridPrivateKeys } from './types';

export const PASSWORD_VAULT = 'password_argon2id';
export const RECOVERY_VAULT = 'recovery_seed';
export type VaultType = typeof PASSWORD_VAULT | typeof RECOVERY_VAULT;

/** Upper bound of a request body: two vaults (about 12 KiB each) and the public keys */
export const VAULT_BODY_MAX_BYTES = 64 * 1024;
/** Upper bound of one stored vault envelope (today about 11.7 KiB) */
export const VAULT_ENVELOPE_MAX_LENGTH = 16 * 1024;
/** Five digests take about 900 characters */
const USED_PASSWORDS_MAX_LENGTH = 4096;
/** Argon2id passes of the password vault; the seed vault always uses 1 */
export const MAX_KDF_ITERATIONS = 10;

/** X25519: 32 bytes; ML-KEM-768: 1184 bytes; Ed25519: 32 bytes; ML-DSA-65: 1952 bytes (Base64) */
const X25519_PUBLIC_KEY = /^[A-Za-z0-9+/]{43}=$/;
const MLKEM_PUBLIC_KEY = /^[A-Za-z0-9+/]{1579}=$/;
const ED25519_PUBLIC_KEY = /^[A-Za-z0-9+/]{43}=$/;
const MLDSA_PUBLIC_KEY = /^[A-Za-z0-9+/]{2603}=$/;
/** 32-byte salt */
const KDF_SALT = /^[A-Za-z0-9+/]{43}=$/;
/** AES-GCM IV of 12 bytes */
const IV = /^[A-Za-z0-9+/]{16}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export interface VaultPublicKeys {
  x25519PublicKey: string;
  mlkemPublicKey: string;
  keyVersion: number;
  ed25519PublicKey?: string;
  mldsaPublicKey?: string;
}

export interface VaultUploadRecord {
  vaultType: VaultType;
  encryptedPrivateKey: string;
  kdfSalt: string;
  iterations: number;
}

export interface VaultUpload {
  publicKeys: VaultPublicKeys | null;
  vaults: VaultUploadRecord[];
  /** The earlier vault passwords as the browser sealed them */
  usedPasswords: string | null;
}

export interface VaultRow {
  vault_type: VaultType;
  encrypted_private_key: string;
  kdf_salt: string;
  kdf_iterations: number | null;
}

export interface VaultResponse {
  publicKeys: VaultPublicKeys | null;
  vaults: VaultRow[];
  usedPasswords: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[]): boolean => Object.keys(value).every((key) => allowed.includes(key));
const isVaultType = (value: unknown): value is VaultType => value === PASSWORD_VAULT || value === RECOVERY_VAULT;

/** The AES-GCM envelope `{ ciphertext, iv }` as JSON text, the only shape the vaults store */
export function isVaultEnvelope(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > VAULT_ENVELOPE_MAX_LENGTH) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return false;
  }
  if (!isRecord(parsed) || !onlyKeys(parsed, ['ciphertext', 'iv'])) return false;
  return typeof parsed.ciphertext === 'string' && BASE64.test(parsed.ciphertext) && typeof parsed.iv === 'string' && IV.test(parsed.iv);
}

/** The same envelope around the earlier vault passwords (usedPasswords.ts), which the database keeps shorter */
const isUsedPasswordsEnvelope = (value: unknown): value is string => isVaultEnvelope(value) && value.length <= USED_PASSWORDS_MAX_LENGTH;

/** The stored envelope as an AES payload; null when it is not one */
export function parseVaultEnvelope(value: unknown): AesEncryptedPayload | null {
  if (!isVaultEnvelope(value)) return null;
  const parsed: unknown = JSON.parse(value);
  if (!isRecord(parsed) || typeof parsed.ciphertext !== 'string' || typeof parsed.iv !== 'string') return null;
  return { ciphertext: parsed.ciphertext, iv: parsed.iv };
}

/**
 * Decrypted private keys of a vault or the session store: encryption keys
 * always, signing keys both or neither (older vaults have none). Lengths are
 * not pinned, so vaults from earlier key formats still open.
 */
export function parseHybridPrivateKeys(value: unknown): HybridPrivateKeys | null {
  if (!isRecord(value) || !onlyKeys(value, ['x25519PrivateKey', 'mlkemSecretKey', 'ed25519PrivateKey', 'mldsaSecretKey'])) return null;
  const { x25519PrivateKey, mlkemSecretKey, ed25519PrivateKey, mldsaSecretKey } = value;
  const isKey = (key: unknown): key is string => typeof key === 'string' && key.length > 0 && BASE64.test(key);
  if (!isKey(x25519PrivateKey) || !isKey(mlkemSecretKey)) return null;
  if (ed25519PrivateKey === undefined && mldsaSecretKey === undefined) return { x25519PrivateKey, mlkemSecretKey };
  if (!isKey(ed25519PrivateKey) || !isKey(mldsaSecretKey)) return null;
  return { x25519PrivateKey, mlkemSecretKey, ed25519PrivateKey, mldsaSecretKey };
}

function validIterations(type: VaultType, value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return false;
  return type === RECOVERY_VAULT ? value === 1 : value >= 1 && value <= MAX_KDF_ITERATIONS;
}

/** Public keys: encryption keys always, signing keys both or neither */
export function parseVaultPublicKeys(value: unknown): VaultPublicKeys | null {
  if (!isRecord(value) || !onlyKeys(value, ['x25519PublicKey', 'mlkemPublicKey', 'keyVersion', 'ed25519PublicKey', 'mldsaPublicKey'])) return null;
  const { x25519PublicKey, mlkemPublicKey, keyVersion, ed25519PublicKey, mldsaPublicKey } = value;
  if (typeof x25519PublicKey !== 'string' || !X25519_PUBLIC_KEY.test(x25519PublicKey)) return null;
  if (typeof mlkemPublicKey !== 'string' || !MLKEM_PUBLIC_KEY.test(mlkemPublicKey)) return null;
  if (typeof keyVersion !== 'number' || !Number.isInteger(keyVersion) || keyVersion < 1 || keyVersion > 1000) return null;
  const keys: VaultPublicKeys = { x25519PublicKey, mlkemPublicKey, keyVersion };
  if (ed25519PublicKey === undefined && mldsaPublicKey === undefined) return keys;
  if (typeof ed25519PublicKey !== 'string' || !ED25519_PUBLIC_KEY.test(ed25519PublicKey)) return null;
  if (typeof mldsaPublicKey !== 'string' || !MLDSA_PUBLIC_KEY.test(mldsaPublicKey)) return null;
  return { ...keys, ed25519PublicKey, mldsaPublicKey };
}

function parseUploadRecord(value: unknown): VaultUploadRecord | null {
  if (!isRecord(value) || !onlyKeys(value, ['vaultType', 'encryptedPrivateKey', 'kdfSalt', 'iterations'])) return null;
  const { vaultType, encryptedPrivateKey, kdfSalt, iterations } = value;
  if (!isVaultType(vaultType) || !isVaultEnvelope(encryptedPrivateKey)) return null;
  if (typeof kdfSalt !== 'string' || !KDF_SALT.test(kdfSalt) || !validIterations(vaultType, iterations)) return null;
  return { vaultType, encryptedPrivateKey, kdfSalt, iterations };
}

/** POST body: public keys and/or one vault of each type; null when anything is off */
export function parseVaultUpload(value: unknown): VaultUpload | null {
  if (!isRecord(value) || !onlyKeys(value, ['publicKeys', 'vaults', 'usedPasswords'])) return null;
  const publicKeys = value.publicKeys === undefined ? null : parseVaultPublicKeys(value.publicKeys);
  if (value.publicKeys !== undefined && !publicKeys) return null;
  const rawVaults = value.vaults === undefined ? [] : value.vaults;
  if (!Array.isArray(rawVaults) || rawVaults.length > 2) return null;
  const vaults: VaultUploadRecord[] = [];
  for (const raw of rawVaults) {
    const record = parseUploadRecord(raw);
    if (!record || vaults.some((vault) => vault.vaultType === record.vaultType)) return null;
    vaults.push(record);
  }
  const usedPasswords = value.usedPasswords ?? null;
  if (usedPasswords !== null && !isUsedPasswordsEnvelope(usedPasswords)) return null;
  if (!publicKeys && vaults.length === 0 && !usedPasswords) return null;
  return { publicKeys, vaults, usedPasswords };
}

function parseVaultRow(value: unknown): VaultRow | null {
  if (!isRecord(value) || !onlyKeys(value, ['vault_type', 'encrypted_private_key', 'kdf_salt', 'kdf_iterations'])) return null;
  const { vault_type, encrypted_private_key, kdf_salt, kdf_iterations } = value;
  if (!isVaultType(vault_type) || !isVaultEnvelope(encrypted_private_key) || typeof kdf_salt !== 'string' || !KDF_SALT.test(kdf_salt)) return null;
  if (kdf_iterations !== null && !(typeof kdf_iterations === 'number' && Number.isInteger(kdf_iterations) && kdf_iterations >= 1 && kdf_iterations <= MAX_KDF_ITERATIONS)) return null;
  return { vault_type, encrypted_private_key, kdf_salt, kdf_iterations };
}

/** GET answer as the browser reads it; rows of unknown types are skipped, and a list of earlier passwords in another shape */
export function parseVaultResponse(value: unknown): VaultResponse | null {
  if (!isRecord(value) || !Array.isArray(value.vaults)) return null;
  const publicKeys = value.publicKeys === null ? null : parseVaultPublicKeys(value.publicKeys);
  if (value.publicKeys !== null && !publicKeys) return null;
  const vaults = value.vaults.map(parseVaultRow).filter((row): row is VaultRow => row !== null);
  return { publicKeys, vaults, usedPasswords: isUsedPasswordsEnvelope(value.usedPasswords) ? value.usedPasswords : null };
}
