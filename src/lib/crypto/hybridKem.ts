/**
 * Hybrid Post-Quantum Key Encapsulation Mechanism (Hybrid KEM)
 * Combines Classical X25519 with Post-Quantum ML-KEM-768 (FIPS 203 / Kyber-768)
 * via HKDF-SHA256 combiner.
 */

import { x25519 } from '@noble/curves/ed25519.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { base64ToBytes, bytesToBase64 } from './encoding';
import { combineHybridSecrets } from './kdf';
import type {
  HybridEncapsulationCiphertext,
  HybridKeypair,
  HybridPrivateKeys,
  HybridPublicKeys,
} from './types';

/**
 * Generates a full hybrid identity keypair (X25519 + ML-KEM-768)
 */
export function generateHybridKeypair(): HybridKeypair {
  const xPrivate = x25519.utils.randomSecretKey();
  const xPublic = x25519.getPublicKey(xPrivate);

  const mlKemKeys = ml_kem768.keygen();

  return {
    x25519: {
      publicKey: xPublic,
      privateKey: xPrivate,
    },
    mlkem: {
      publicKey: mlKemKeys.publicKey,
      secretKey: mlKemKeys.secretKey,
    },
  };
}

/**
 * Derives a hybrid keypair deterministically from a 32-byte seed (HKDF-SHA256
 * to an X25519 secret and the 64-byte ML-KEM-768 key generation seed).
 * `info` binds the keypair to its use, e.g. one campaign DM key version.
 */
export async function deriveHybridKeypair(seed: Uint8Array, info: string): Promise<HybridKeypair> {
  if (seed.length !== 32) throw new Error('Hybrid keypair seeds are 32 bytes');
  const material = await crypto.subtle.importKey('raw', seed.slice().buffer, 'HKDF', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new TextEncoder().encode(info) },
      material,
      (32 + 64) * 8,
    ),
  );
  const xPrivate = bits.slice(0, 32);
  const mlKemKeys = ml_kem768.keygen(bits.slice(32));
  return {
    x25519: { publicKey: x25519.getPublicKey(xPrivate), privateKey: xPrivate },
    mlkem: { publicKey: mlKemKeys.publicKey, secretKey: mlKemKeys.secretKey },
  };
}

/**
 * Serializes public keys to base64 strings for profile storage
 */
export function serializePublicKeys(keypair: HybridKeypair): HybridPublicKeys {
  return {
    x25519PublicKey: bytesToBase64(keypair.x25519.publicKey),
    mlkemPublicKey: bytesToBase64(keypair.mlkem.publicKey),
    keyVersion: 1,
  };
}

/**
 * Serializes private keys to base64 strings for vault encryption
 */
export function serializePrivateKeys(keypair: HybridKeypair): HybridPrivateKeys {
  return {
    x25519PrivateKey: bytesToBase64(keypair.x25519.privateKey),
    mlkemSecretKey: bytesToBase64(keypair.mlkem.secretKey),
  };
}

/**
 * Deserializes private keys from base64 strings
 */
export function deserializePrivateKeys(privKeys: HybridPrivateKeys): {
  x25519PrivateKey: Uint8Array;
  mlkemSecretKey: Uint8Array;
} {
  return {
    x25519PrivateKey: base64ToBytes(privKeys.x25519PrivateKey),
    mlkemSecretKey: base64ToBytes(privKeys.mlkemSecretKey),
  };
}

/**
 * Encapsulates a shared secret for a recipient using their hybrid public keys
 */
export async function encapsulateHybrid(recipientKeys: HybridPublicKeys): Promise<{
  sharedSecret: Uint8Array;
  encapsulation: HybridEncapsulationCiphertext;
}> {
  const recipientX25519 = base64ToBytes(recipientKeys.x25519PublicKey);
  const recipientMlkem = base64ToBytes(recipientKeys.mlkemPublicKey);

  // 1. Classical Ephemeral X25519
  const ephemeralXPrivate = x25519.utils.randomSecretKey();
  const ephemeralXPublic = x25519.getPublicKey(ephemeralXPrivate);
  const x25519SharedSecret = x25519.getSharedSecret(ephemeralXPrivate, recipientX25519);

  // 2. Post-Quantum ML-KEM-768 Encapsulation
  const mlkemResult = ml_kem768.encapsulate(recipientMlkem);

  // 3. Combine both secrets via HKDF-SHA256
  const combinedSharedSecret = await combineHybridSecrets(
    x25519SharedSecret,
    mlkemResult.sharedSecret
  );

  return {
    sharedSecret: combinedSharedSecret,
    encapsulation: {
      ephemeralX25519PublicKey: bytesToBase64(ephemeralXPublic),
      mlkemCiphertext: bytesToBase64(mlkemResult.cipherText),
    },
  };
}

/**
 * Decapsulates a shared secret using own private keys and recipient's encapsulation ciphertext
 */
export async function decapsulateHybrid(
  myPrivateKeys: HybridPrivateKeys,
  encapsulation: HybridEncapsulationCiphertext
): Promise<Uint8Array> {
  const { x25519PrivateKey, mlkemSecretKey } = deserializePrivateKeys(myPrivateKeys);
  const ephemeralX25519Public = base64ToBytes(encapsulation.ephemeralX25519PublicKey);
  const mlkemCiphertext = base64ToBytes(encapsulation.mlkemCiphertext);

  // 1. Classical X25519 DH
  const x25519SharedSecret = x25519.getSharedSecret(x25519PrivateKey, ephemeralX25519Public);

  // 2. Post-Quantum ML-KEM-768 Decapsulation
  const mlkemSharedSecret = ml_kem768.decapsulate(mlkemCiphertext, mlkemSecretKey);

  // 3. Combine both secrets via HKDF-SHA256
  return await combineHybridSecrets(x25519SharedSecret, mlkemSharedSecret);
}
