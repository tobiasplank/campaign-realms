/**
 * Server-side shape checks of sealed inventory entries (API routes for the
 * inventory ledger and trade negotiations). Contents stay encrypted; only
 * sizes and formats are checked.
 */
import { UUID } from '../characters/server';
import { base64ByteLength } from '../characters/wire';
import { CIPHERTEXT_TIERS } from '../crypto/padding';
import { HYBRID_WRAPPED_BYTES } from '../crypto/keyWrap';
import { HYBRID_SIGNATURE_BYTES } from '../crypto/signing';
import type { CharacterEntryWrite } from './inventoryWire';
import type { Json } from '../../types/database.types';

/** Tiers up to 64 KiB, the column limit */
const TIERS = CIPHERTEXT_TIERS.filter((tier) => tier <= 64 * 1024) as readonly number[];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export const isWrapped = (value: unknown) => base64ByteLength(value, HYBRID_WRAPPED_BYTES) === HYBRID_WRAPPED_BYTES;

export function sealedOk(entry: Record<string, unknown>): boolean {
  return (
    Number.isInteger(entry.dmKeyVersion) &&
    (entry.dmKeyVersion as number) > 0 &&
    isWrapped(entry.dmWrappedKey) &&
    base64ByteLength(entry.iv, 12) === 12 &&
    TIERS.includes(base64ByteLength(entry.ciphertext, 64 * 1024) ?? -1) &&
    base64ByteLength(entry.signature, HYBRID_SIGNATURE_BYTES) === HYBRID_SIGNATURE_BYTES
  );
}

export function isCharacterEntry(value: unknown): value is CharacterEntryWrite {
  return isObject(value) && Object.keys(value).length === 7 && typeof value.characterId === 'string' && UUID.test(value.characterId) && isWrapped(value.ownerWrappedKey) && sealedOk(value);
}

/** The entry as the RPCs read it */
export const characterEntryJson = (entry: CharacterEntryWrite): Json => ({
  dmKeyVersion: entry.dmKeyVersion,
  dmWrappedKey: entry.dmWrappedKey,
  iv: entry.iv,
  ciphertext: entry.ciphertext,
  signature: entry.signature,
  characterId: entry.characterId,
  ownerWrappedKey: entry.ownerWrappedKey,
});
