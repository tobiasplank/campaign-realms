/**
 * Hardware-accelerated AES-256-GCM Symmetrical Encryption (SubtleCrypto)
 */

import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from './encoding';
import type { AesEncryptedPayload } from './types';

const AES_ALGORITHM = 'AES-GCM';
const KEY_LENGTH_BITS = 256;
const IV_LENGTH_BYTES = 12; // 96 bits recommended for AES-GCM

export function generateRawAesKey(): Uint8Array {
  const key = new Uint8Array(KEY_LENGTH_BITS / 8);
  crypto.getRandomValues(key);
  return key;
}

export function generateRandomIv(): Uint8Array {
  const iv = new Uint8Array(IV_LENGTH_BYTES);
  crypto.getRandomValues(iv);
  return iv;
}

export async function importAesKey(rawKey: Uint8Array): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    'raw',
    rawKey,
    { name: AES_ALGORITHM, length: KEY_LENGTH_BITS },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptAesGcm(
  keyInput: Uint8Array | CryptoKey,
  plaintextInput: Uint8Array | string
): Promise<AesEncryptedPayload> {
  const cryptoKey = keyInput instanceof Uint8Array ? await importAesKey(keyInput) : keyInput;
  const plaintext = typeof plaintextInput === 'string' ? utf8ToBytes(plaintextInput) : plaintextInput;
  const iv = generateRandomIv();

  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: AES_ALGORITHM,
      iv,
    },
    cryptoKey,
    plaintext
  );

  return {
    ciphertext: bytesToBase64(new Uint8Array(ciphertextBuffer)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptAesGcm(
  keyInput: Uint8Array | CryptoKey,
  payload: AesEncryptedPayload
): Promise<Uint8Array> {
  const cryptoKey = keyInput instanceof Uint8Array ? await importAesKey(keyInput) : keyInput;
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);

  const decryptedBuffer = await crypto.subtle.decrypt(
    {
      name: AES_ALGORITHM,
      iv,
    },
    cryptoKey,
    ciphertext
  );

  return new Uint8Array(decryptedBuffer);
}

export async function decryptAesGcmUtf8(
  keyInput: Uint8Array | CryptoKey,
  payload: AesEncryptedPayload
): Promise<string> {
  const decryptedBytes = await decryptAesGcm(keyInput, payload);
  return bytesToUtf8(decryptedBytes);
}

export async function encryptJson(
  keyInput: Uint8Array | CryptoKey,
  data: unknown
): Promise<AesEncryptedPayload> {
  const jsonString = JSON.stringify(data);
  return encryptAesGcm(keyInput, jsonString);
}

export async function decryptJson<T = unknown>(
  keyInput: Uint8Array | CryptoKey,
  payload: AesEncryptedPayload
): Promise<T> {
  const jsonString = await decryptAesGcmUtf8(keyInput, payload);
  return JSON.parse(jsonString) as T;
}
