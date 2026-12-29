/**
 * Wire format of a DM role's edit of a player's character (edits.ts), shared
 * by the API routes and the browser. All binary fields are base64.
 */
import { int, looseObject, nullable, obj, str, type Parser } from '../api/wire';
import { signingKeysWire } from '../crypto/keysWire';
import type { SealedProposalPart } from '../crypto/characterProposals';
import type { HybridPublicKeys, SigningPublicKeys } from '../crypto/types';
import { characterPersonWire, type CharacterPerson } from './wire';

/** The author's signed approval of the sheet that comes out of the edit */
export interface EditApproval {
  revision: number;
  sheetHash: string;
  signature: string;
}

/** Names one waiting edit: revisions start again with the next one, so the id belongs to them */
export interface EditRef {
  id: string;
  revision: number;
}

export interface StoredEdit extends EditRef {
  dmKeyVersion: number;
  dmWrappedKey: string;
  ownerWrappedKey: string;
  part: SealedProposalPart;
  approval: EditApproval | null;
  author: CharacterPerson;
  updatedAt: string;
}

/** GET /api/campaigns/<id>/character-edits?character=<id> */
export interface EditResponse {
  edit: StoredEdit | null;
  owner: { id: string; signingKeys: SigningPublicKeys | null; publicKeys: HybridPublicKeys | null };
}

/** PUT body (DM roles) */
export interface EditWrite {
  characterId: string;
  /** The edit this one goes on from; null creates one */
  former: EditRef | null;
  dmKeyVersion: number;
  dmWrappedKey: string;
  ownerWrappedKey: string;
  part: SealedProposalPart;
  approval: EditApproval | null;
}

export const editResponseWire: Parser<EditResponse> = looseObject({
  edit: nullable(
    obj({
      id: str,
      revision: int,
      dmKeyVersion: int,
      dmWrappedKey: str,
      ownerWrappedKey: str,
      part: obj({ iv: str, ciphertext: str, signature: str }),
      approval: nullable(obj({ revision: int, sheetHash: str, signature: str })),
      author: characterPersonWire,
      updatedAt: str,
    }),
  ),
  owner: obj({ id: str, signingKeys: nullable(signingKeysWire), publicKeys: nullable(obj({ x25519PublicKey: str, mlkemPublicKey: str })) }),
});
