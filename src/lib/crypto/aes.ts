/**
 * Hardware-accelerated AES-256-GCM Symmetrical Encryption (SubtleCrypto)
 *
 * `aad` (additional authenticated data) binds a ciphertext to its context,
 * e.g. the row it belongs to. Decryption fails if the context differs, so a
 * server can't swap ciphertexts between rows unnoticed.
 */

import { base64ToBytes, bytesToBase64, bytesToUtf8, toBufferSource, utf8ToBytes } from './encoding';
import { padPlaintext } from './padding';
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
    toBufferSource(rawKey),
    { name: AES_ALGORITHM, length: KEY_LENGTH_BITS },
    false,
    ['encrypt', 'decrypt']
  );
}

/** GCM parameters; `additionalData` only when a context is given */
function gcmParams(iv: Uint8Array, aad?: Uint8Array): AesGcmParams {
  const params: AesGcmParams = { name: AES_ALGORITHM, iv: toBufferSource(iv) };
  if (aad) params.additionalData = toBufferSource(aad);
  return params;
}

export async function encryptAesGcm(
  keyInput: Uint8Array | CryptoKey,
  plaintextInput: Uint8Array | string,
  aad?: Uint8Array
): Promise<AesEncryptedPayload> {
  const cryptoKey = keyInput instanceof Uint8Array ? await importAesKey(keyInput) : keyInput;
  const plaintext = typeof plaintextInput === 'string' ? utf8ToBytes(plaintextInput) : plaintextInput;
  const iv = generateRandomIv();

  const ciphertextBuffer = await crypto.subtle.encrypt(gcmParams(iv, aad), cryptoKey, toBufferSource(plaintext));

  return {
    ciphertext: bytesToBase64(new Uint8Array(ciphertextBuffer)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptAesGcm(
  keyInput: Uint8Array | CryptoKey,
  payload: AesEncryptedPayload,
  aad?: Uint8Array
): Promise<Uint8Array> {
  const cryptoKey = keyInput instanceof Uint8Array ? await importAesKey(keyInput) : keyInput;
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);

  const decryptedBuffer = await crypto.subtle.decrypt(gcmParams(iv, aad), cryptoKey, toBufferSource(ciphertext));

  return new Uint8Array(decryptedBuffer);
}

export async function decryptAesGcmUtf8(
  keyInput: Uint8Array | CryptoKey,
  payload: AesEncryptedPayload,
  aad?: Uint8Array
): Promise<string> {
  const decryptedBytes = await decryptAesGcm(keyInput, payload, aad);
  return bytesToUtf8(decryptedBytes);
}

/** Content padded to a fixed size first, so its length stays unknown (`padding.ts`); `unpadPlaintext` takes that off after `decryptAesGcm` */
export const encryptPadded = (keyInput: Uint8Array | CryptoKey, content: Uint8Array, aad?: Uint8Array): Promise<AesEncryptedPayload> => encryptAesGcm(keyInput, padPlaintext(content), aad);

export async function encryptJson(
  keyInput: Uint8Array | CryptoKey,
  data: unknown,
  aad?: Uint8Array
): Promise<AesEncryptedPayload> {
  const jsonString = JSON.stringify(data);
  return encryptAesGcm(keyInput, jsonString, aad);
}

/** Decrypted JSON as `unknown`; callers parse it with their strict parser ([CODE-2]) */
export async function decryptJson(
  keyInput: Uint8Array | CryptoKey,
  payload: AesEncryptedPayload,
  aad?: Uint8Array
): Promise<unknown> {
  const jsonString = await decryptAesGcmUtf8(keyInput, payload, aad);
  const value: unknown = JSON.parse(jsonString);
  return value;
}
