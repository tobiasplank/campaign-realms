/**
 * Key fingerprints (phase 12, plan section 6.4 item 5).
 *
 * A malicious server could hand out its own public keys instead of a
 * member's, and the DM would then encrypt campaign keys for the server. Two
 * people can rule that out by comparing a fingerprint of the keys once, in
 * person or over a channel they trust, like the safety numbers of messengers.
 *
 * The fingerprint is SHA-512 over a versioned label, the user id and the
 * four public keys (X25519, ML-KEM-768, Ed25519, ML-DSA-65), each length
 * prefixed. The first 60 bytes become 60 digits in 12 groups of five: every
 * group is five bytes read as a number, modulo 100000.
 */
import { base64ToBytes, toBufferSource, utf8ToBytes } from './encoding';

const LABEL = 'CampaignRealms key fingerprint v1';
const GROUPS = 12;
const BYTES_PER_GROUP = 5;

export interface PublicIdentityKeys {
  x25519PublicKey: string;
  mlkemPublicKey: string;
  ed25519PublicKey?: string;
  mldsaPublicKey?: string;
}

/** True if the keys include the signing keys a fingerprint needs */
export const hasFullKeys = (keys: PublicIdentityKeys): keys is Required<PublicIdentityKeys> =>
  Boolean(keys.x25519PublicKey && keys.mlkemPublicKey && keys.ed25519PublicKey && keys.mldsaPublicKey);

function lengthPrefixed(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + 4 + part.length, 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (const part of parts) {
    view.setUint32(offset, part.length);
    out.set(part, offset + 4);
    offset += 4 + part.length;
  }
  return out;
}

/** 60 digits, without separators */
export async function keyFingerprint(userId: string, keys: Required<PublicIdentityKeys>): Promise<string> {
  const input = lengthPrefixed([
    utf8ToBytes(LABEL),
    utf8ToBytes(userId),
    base64ToBytes(keys.x25519PublicKey),
    base64ToBytes(keys.mlkemPublicKey),
    base64ToBytes(keys.ed25519PublicKey),
    base64ToBytes(keys.mldsaPublicKey),
  ]);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-512', toBufferSource(input)));
  let digits = '';
  for (let group = 0; group < GROUPS; group++) {
    let value = 0;
    for (let index = 0; index < BYTES_PER_GROUP; index++) value = value * 256 + digest[group * BYTES_PER_GROUP + index];
    digits += String(value % 100000).padStart(5, '0');
  }
  return digits;
}

/** Groups of five digits for display ("12345 67890 ...") */
export const fingerprintGroups = (digits: string): string[] => digits.match(/\d{5}/g) ?? [];
