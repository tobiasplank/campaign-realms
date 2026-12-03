/**
 * Size padding: plaintexts are padded so that every ciphertext has one of a
 * few fixed sizes (1, 4, 16, 64 or 256 KiB including the 16-byte GCM tag).
 * The server then only learns the size tier, not for example the length of a
 * backstory (plan section 6.2).
 *
 * Padded layout: 4-byte big-endian length of the content, the content, zeros.
 */

const KIB = 1024;
/** Ciphertext sizes in bytes; the largest matches the database limit (262144 bytes) */
export const CIPHERTEXT_TIERS = [1 * KIB, 4 * KIB, 16 * KIB, 64 * KIB, 256 * KIB] as const;
export const GCM_TAG_BYTES = 16;
const LENGTH_BYTES = 4;

/** Largest content that fits into the largest tier */
export const MAX_PADDED_CONTENT_BYTES = CIPHERTEXT_TIERS[CIPHERTEXT_TIERS.length - 1] - GCM_TAG_BYTES - LENGTH_BYTES;

export class PaddingError extends Error {}

export function padPlaintext(content: Uint8Array): Uint8Array {
  const tier = CIPHERTEXT_TIERS.find((size) => content.length <= size - GCM_TAG_BYTES - LENGTH_BYTES);
  if (tier === undefined) throw new PaddingError(`Content exceeds ${MAX_PADDED_CONTENT_BYTES} bytes`);
  const padded = new Uint8Array(tier - GCM_TAG_BYTES);
  new DataView(padded.buffer).setUint32(0, content.length);
  padded.set(content, LENGTH_BYTES);
  return padded;
}

export function unpadPlaintext(padded: Uint8Array): Uint8Array {
  if (!CIPHERTEXT_TIERS.some((size) => size - GCM_TAG_BYTES === padded.length)) {
    throw new PaddingError('Padded plaintext has no valid tier size');
  }
  const length = new DataView(padded.buffer, padded.byteOffset, padded.byteLength).getUint32(0);
  if (length > padded.length - LENGTH_BYTES) throw new PaddingError('Invalid content length');
  // The padding must be zeros; anything else means the sender didn't follow the format.
  for (let index = LENGTH_BYTES + length; index < padded.length; index++) {
    if (padded[index] !== 0) throw new PaddingError('Non-zero padding');
  }
  return padded.slice(LENGTH_BYTES, LENGTH_BYTES + length);
}

export const isCiphertextTierSize = (bytes: number): boolean => (CIPHERTEXT_TIERS as readonly number[]).includes(bytes);
