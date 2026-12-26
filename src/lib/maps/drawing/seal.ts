/**
 * Sealing the pieces of a drawing (plan 20261224_plan_map_drawing.md,
 * section 3) with the key from its head. Padded like all content, so the
 * server learns only the size tier, and bound to campaign, drawing, number
 * and revision, so it can't pass off a piece as another or an older one.
 */
import { decryptAesGcm, encryptAesGcm } from '../../crypto/aes';
import { base64ToBytes, utf8ToBytes } from '../../crypto/encoding';
import { padPlaintext, unpadPlaintext } from '../../crypto/padding';
import type { AesEncryptedPayload } from '../../crypto/types';

export interface PieceAt {
  campaignId: string;
  drawingId: string;
  slot: number;
  revision: number;
}

const context = ({ campaignId, drawingId, slot, revision }: PieceAt): Uint8Array => utf8ToBytes(`campaign-realms/map-piece/v1/${campaignId.toLowerCase()}/${drawingId.toLowerCase()}/${slot}/${revision}`);

/** `key` as in the head, Base64 */
export const sealPiece = (key: string, at: PieceAt, content: Uint8Array): Promise<AesEncryptedPayload> => encryptAesGcm(base64ToBytes(key), padPlaintext(content), context(at));

/** The packed content, or null when key, place or bytes don't belong together */
export async function openPiece(key: string, at: PieceAt, sealed: AesEncryptedPayload): Promise<Uint8Array | null> {
  try {
    return unpadPlaintext(await decryptAesGcm(base64ToBytes(key), sealed, context(at)));
  } catch {
    return null;
  }
}
