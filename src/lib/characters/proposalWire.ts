/**
 * Wire format of character proposals (plan section 7.11, phase 10c), shared
 * by the API route and the browser. All binary fields are base64.
 */
import type { SealedProposalPart } from '../crypto/characterProposals';

export const PROPOSAL_STATUSES = ['draft', 'sent', 'answered'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

export const toProposalStatus = (value: unknown): ProposalStatus | null =>
  (PROPOSAL_STATUSES as readonly unknown[]).includes(value) ? (value as ProposalStatus) : null;

export interface StoredProposal {
  status: ProposalStatus;
  /** Revision of the DM part (counted by the server) */
  revision: number;
  authorId: string;
  dmKeyVersion: number;
  dmWrappedKey: string;
  ownerWrappedKey: string;
  dm: SealedProposalPart;
  /** DM revision the answers refer to (0 without answers) */
  playerRevision: number;
  player: SealedProposalPart | null;
  updatedAt: string;
}

interface PublicSigningKeys {
  ed25519PublicKey: string;
  mldsaPublicKey: string;
}

/** GET /api/campaigns/<id>/proposals?character=<id> */
export interface ProposalResponse {
  proposal: StoredProposal | null;
  owner: {
    id: string;
    signingKeys: PublicSigningKeys | null;
    publicKeys: { x25519PublicKey: string; mlkemPublicKey: string } | null;
  };
  /** Signing keys of the DM who wrote the current DM part */
  author: PublicSigningKeys | null;
}

/** PUT body (DM roles): the DM part, a new key wrap and the status */
export interface ProposalWrite {
  characterId: string;
  status: 'draft' | 'sent';
  /** Current revision for updates, 0 to create */
  revision: number;
  dmKeyVersion: number;
  dmWrappedKey: string;
  ownerWrappedKey: string;
  dm: SealedProposalPart;
}

/** POST body (owner): answers to the current revision */
export interface ProposalAnswerWrite {
  characterId: string;
  revision: number;
  player: SealedProposalPart;
}
