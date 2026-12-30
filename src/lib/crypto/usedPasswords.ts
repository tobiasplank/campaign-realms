/**
 * The last five vault passwords as slow, salted digests, so a new one is none
 * of them (block "password rules" of the redesign). Made and read only in
 * the browser: they are stored beside the password vault, encrypted with a key
 * made from the member's private keys, so the server can't try passwords on
 * them. A list that can't be read counts as empty and starts anew.
 */
import { decryptJson, encryptJson } from './aes';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from './encoding';
import { hkdfSha256 } from './kdf';
import type { HybridPrivateKeys } from './types';
import { deriveVaultKeyArgon2id } from './vaultKdf';
import { parseVaultEnvelope } from './vaultWire';
import { isObject, hasOnly } from '../validate';

export interface UsedPassword {
  salt: string;
  digest: string;
}

export interface UsedPasswords {
  v: 1;
  /** Newest first */
  passwords: UsedPassword[];
}

type Keys = Pick<HybridPrivateKeys, 'x25519PrivateKey'>;

const KEPT = 5;
/** Lighter than the vault itself (19 MiB, two passes), because up to five are tried in a row; whoever reads them holds the keys already */
const PASSES = 2;
const MEMORY_KIB = 19_456;
const SALT = /^[A-Za-z0-9+/]{22}==$/;
const DIGEST = /^[A-Za-z0-9+/]{43}=$/;

export function parseUsedPasswords(value: unknown): UsedPasswords | null {
  if (!isObject(value) || !hasOnly(value, ['v', 'passwords']) || value.v !== 1 || !Array.isArray(value.passwords) || value.passwords.length > KEPT) return null;
  const passwords: UsedPassword[] = [];
  for (const entry of value.passwords as unknown[]) {
    if (!isObject(entry) || !hasOnly(entry, ['salt', 'digest'])) return null;
    const { salt, digest } = entry;
    if (typeof salt !== 'string' || !SALT.test(salt) || typeof digest !== 'string' || !DIGEST.test(digest)) return null;
    passwords.push({ salt, digest });
  }
  return { v: 1, passwords };
}

const keyFor = ({ x25519PrivateKey }: Keys): Promise<Uint8Array> => hkdfSha256(base64ToBytes(x25519PrivateKey), new Uint8Array(0), utf8ToBytes('campaign-realms/used-vault-passwords/v1'));

const digestOf = async (password: string, salt: string): Promise<string> => bytesToBase64(await deriveVaultKeyArgon2id(password.normalize('NFC'), base64ToBytes(salt), PASSES, MEMORY_KIB));

export async function openUsedPasswords(envelope: string | null, keys: Keys): Promise<UsedPasswords> {
  const payload = parseVaultEnvelope(envelope);
  const read = payload && parseUsedPasswords(await decryptJson(await keyFor(keys), payload).catch(() => null));
  return read || { v: 1, passwords: [] };
}

export async function isUsedPassword(used: UsedPasswords, password: string): Promise<boolean> {
  for (const { salt, digest } of used.passwords) if ((await digestOf(password, salt)) === digest) return true;
  return false;
}

/** The list with one more password, sealed for the server */
export async function sealUsedPasswords(used: UsedPasswords, password: string, keys: Keys): Promise<string> {
  const salt = bytesToBase64(crypto.getRandomValues(new Uint8Array(16)));
  const next: UsedPasswords = { v: 1, passwords: [{ salt, digest: await digestOf(password, salt) }, ...used.passwords].slice(0, KEPT) };
  return JSON.stringify(await encryptJson(await keyFor(keys), next));
}
