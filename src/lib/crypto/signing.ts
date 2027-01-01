/**
 * Hybrid signatures: Ed25519 (classical) and ML-DSA-65 (FIPS 204, post-quantum).
 *
 * A hybrid signature is valid only if both signatures are valid, so it stays
 * secure as long as one of the two schemes is unbroken. Every signature is
 * bound to a domain (what is signed), so a signature over a character section
 * can never be replayed as an approval or the other way round.
 *
 * Wire format: version byte, Ed25519 signature (64 bytes), ML-DSA-65
 * signature (3309 bytes); 3374 bytes in total.
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from './encoding';
import type { SigningPrivateKeys, SigningPublicKeys } from './types';

export const SIGNATURE_VERSION = 1;
const ED25519_SIGNATURE_BYTES = 64;
const MLDSA_SIGNATURE_BYTES = 3309;
export const HYBRID_SIGNATURE_BYTES = 1 + ED25519_SIGNATURE_BYTES + MLDSA_SIGNATURE_BYTES;

export const ED25519_PUBLIC_KEY_BYTES = 32;
export const MLDSA_PUBLIC_KEY_BYTES = 1952;
const ED25519_SECRET_KEY_BYTES = 32;
const MLDSA_SECRET_KEY_BYTES = 4032;

/** What a signature is about; part of the signed message */
export const SIGNATURE_DOMAINS = ['character-section', 'character-approval', 'campaign-content', 'character-proposal', 'advancement-request', 'inventory-change', 'former-member'] as const;
export type SignatureDomain = (typeof SIGNATURE_DOMAINS)[number];

export interface SigningKeypair {
  ed25519: { publicKey: Uint8Array; secretKey: Uint8Array };
  mldsa: { publicKey: Uint8Array; secretKey: Uint8Array };
}

export function generateSigningKeypair(): SigningKeypair {
  return { ed25519: ed25519.keygen(), mldsa: ml_dsa65.keygen() };
}

export function serializeSigningPublicKeys(keypair: SigningKeypair): SigningPublicKeys {
  return {
    ed25519PublicKey: bytesToBase64(keypair.ed25519.publicKey),
    mldsaPublicKey: bytesToBase64(keypair.mldsa.publicKey),
  };
}

export function serializeSigningPrivateKeys(keypair: SigningKeypair): SigningPrivateKeys {
  return {
    ed25519PrivateKey: bytesToBase64(keypair.ed25519.secretKey),
    mldsaSecretKey: bytesToBase64(keypair.mldsa.secretKey),
  };
}

/** Domain-separated message: `campaign-realms/<domain>/v1`, a zero byte, the payload */
function domainMessage(domain: SignatureDomain, message: Uint8Array): Uint8Array {
  const prefix = utf8ToBytes(`campaign-realms/${domain}/v1`);
  const result = new Uint8Array(prefix.length + 1 + message.length);
  result.set(prefix, 0);
  result.set(message, prefix.length + 1);
  return result;
}

export function signHybrid(domain: SignatureDomain, message: Uint8Array, keys: SigningPrivateKeys): Uint8Array {
  const edKey = base64ToBytes(keys.ed25519PrivateKey);
  const mldsaKey = base64ToBytes(keys.mldsaSecretKey);
  if (edKey.length !== ED25519_SECRET_KEY_BYTES || mldsaKey.length !== MLDSA_SECRET_KEY_BYTES) {
    throw new Error('Invalid signing key');
  }
  const payload = domainMessage(domain, message);
  const signature = new Uint8Array(HYBRID_SIGNATURE_BYTES);
  signature[0] = SIGNATURE_VERSION;
  signature.set(ed25519.sign(payload, edKey), 1);
  signature.set(ml_dsa65.sign(payload, mldsaKey), 1 + ED25519_SIGNATURE_BYTES);
  return signature;
}

/** True only if both signatures are valid; malformed input is invalid, never an exception. */
export function verifyHybrid(
  domain: SignatureDomain,
  message: Uint8Array,
  signature: Uint8Array,
  keys: SigningPublicKeys,
): boolean {
  try {
    if (signature.length !== HYBRID_SIGNATURE_BYTES || signature[0] !== SIGNATURE_VERSION) return false;
    const edKey = base64ToBytes(keys.ed25519PublicKey);
    const mldsaKey = base64ToBytes(keys.mldsaPublicKey);
    if (edKey.length !== ED25519_PUBLIC_KEY_BYTES || mldsaKey.length !== MLDSA_PUBLIC_KEY_BYTES) return false;
    const payload = domainMessage(domain, message);
    const edSignature = signature.subarray(1, 1 + ED25519_SIGNATURE_BYTES);
    const mldsaSignature = signature.subarray(1 + ED25519_SIGNATURE_BYTES);
    // Both checks run, so timing doesn't reveal which one failed.
    const edValid = ed25519.verify(edSignature, payload, edKey);
    const mldsaValid = ml_dsa65.verify(mldsaSignature, payload, mldsaKey);
    return edValid && mldsaValid;
  } catch {
    return false;
  }
}

/** Derives the public keys from the private keys (to check a vault after unlocking) */
export function signingPublicKeysFromPrivate(keys: SigningPrivateKeys): SigningPublicKeys {
  const edKey = base64ToBytes(keys.ed25519PrivateKey);
  const mldsaKey = base64ToBytes(keys.mldsaSecretKey);
  return {
    ed25519PublicKey: bytesToBase64(ed25519.getPublicKey(edKey)),
    mldsaPublicKey: bytesToBase64(ml_dsa65.getPublicKey(mldsaKey)),
  };
}
