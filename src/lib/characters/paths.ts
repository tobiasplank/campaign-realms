/**
 * Browser URLs of characters (plan section 6.9). Characters are addressed by
 * their `public_id` (10 characters Crockford Base32); UUIDs stay internal.
 */
import { isPublicId } from '../campaign/invites';

export const NEW_CHARACTER_PATH = '/characters/new';

/** Premade templates (phase 12) */
export const PREMADE_CHARACTERS_PATH = '/characters/premade';

export const characterPath = (publicId: string): string => `/characters/${publicId}`;

/** Wizard for an existing character (drafts continue here) */
export const characterEditPath = (publicId: string): string => `${characterPath(publicId)}/edit`;

/** Checkpoints of an own character */
export const characterCheckpointsPath = (publicId: string): string => `${characterPath(publicId)}/checkpoints`;

/** Level-up wizard of a complete character (plan level-up, section 5) */
export const characterLevelUpPath = (publicId: string): string => `${characterPath(publicId)}/level-up`;

/**
 * Alignment with campaign rules (plan level-up, section 6): with
 * `campaignPublicId` the character joins that campaign afterwards.
 */
export const characterConformPath = (publicId: string, campaignPublicId?: string): string =>
  `${characterPath(publicId)}/conform${campaignPublicId ? `?campaign=${campaignPublicId}` : ''}`;

/** Same format as campaign public ids (private.random_code) */
export const isCharacterPublicId = isPublicId;

/** A character as members of its campaign see it (review and approval) */
export const campaignCharacterPath = (campaignPublicId: string, characterPublicId: string): string =>
  `/campaigns/${campaignPublicId}/characters/${characterPublicId}`;

/** Opens the proposal of the character, with its answers, on that page (ProposalNotice.tsx) */
export const PROPOSAL_HASH = '#proposal';
export const campaignProposalPath = (campaignPublicId: string, characterPublicId: string): string => `${campaignCharacterPath(campaignPublicId, characterPublicId)}${PROPOSAL_HASH}`;

/** DM roles edit a player's character with the player's wizard */
export const campaignCharacterEditPath = (campaignPublicId: string, characterPublicId: string): string => `${campaignCharacterPath(campaignPublicId, characterPublicId)}/edit`;

/** Where the sheet of each of a campaign's characters opens for this reader: the own sheet, or the campaign's view of others (FB-12) */
export const sheetHrefs = (records: readonly { id: string; publicId: string; owner: { id: string } }[], userId: string, campaignPublicId: string): Map<string, string> =>
  new Map(records.map((record) => [record.id, record.owner.id === userId ? characterPath(record.publicId) : campaignCharacterPath(campaignPublicId, record.publicId)]));
