/** Shape checks of what DM roles and owners seal for each other: proposals and edits (server side) */
import { CIPHERTEXT_TIERS } from '../crypto/padding';
import { HYBRID_WRAPPED_BYTES } from '../crypto/keyWrap';
import { HYBRID_SIGNATURE_BYTES } from '../crypto/signing';
import type { SealedProposalPart } from '../crypto/characterProposals';
import { objectWith } from '../validate';
import { base64ByteLength } from './wire';

export function isSealedPart(value: unknown): value is SealedProposalPart {
  const part = objectWith(value, ['iv', 'ciphertext', 'signature']);
  const maxTier = CIPHERTEXT_TIERS[CIPHERTEXT_TIERS.length - 1];
  return (
    part !== null &&
    base64ByteLength(part.iv, 12) === 12 &&
    (CIPHERTEXT_TIERS as readonly number[]).includes(base64ByteLength(part.ciphertext, maxTier) ?? -1) &&
    base64ByteLength(part.signature, HYBRID_SIGNATURE_BYTES) === HYBRID_SIGNATURE_BYTES
  );
}

export const isWrapped = (value: unknown): value is string => base64ByteLength(value, HYBRID_WRAPPED_BYTES) === HYBRID_WRAPPED_BYTES;
