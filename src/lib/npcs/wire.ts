/**
 * Wire types of NPC characters (plan 20261211_plan_phaseP2e_npcs, section 2).
 *
 * An NPC is a character of kind 'npc'. Its sections are opened through the
 * DM key ('campaign_gm'), the campaign key (the card, while revealed) or the
 * grant of the member it is assigned to ('controller'), never through the
 * owner grant, so the owner may change. Each section names who sealed it
 * (`signedBy`): someone who was allowed to write it then (client.ts).
 */
import type { SectionEnvelope, CharacterSectionName } from '../crypto/characterSections';
import type { Origin } from '../crypto/formerMembers';
import { originWire } from '../crypto/originWire';
import type { HybridPublicKeys, SigningPublicKeys } from '../crypto/types';
import { CHARACTER_STATUSES, envelopeWire, sectionMap, type CharacterStatus } from '../characters/wire';
import { arr, bool, int, looseObject, nullable, obj, oneOf, record, str, type Parser } from '../api/wire';
import { hybridKeysWire, signingKeysWire } from '../crypto/keysWire';

export const NPC_COMBAT_KINDS = ['none', 'build', 'statblock'] as const;
export type NpcCombat = (typeof NPC_COMBAT_KINDS)[number];
export const toNpcCombat = (value: unknown): NpcCombat | null =>
  (NPC_COMBAT_KINDS as readonly unknown[]).includes(value) ? (value as NpcCombat) : null;

export const NPC_RECIPIENT_KINDS = ['campaign', 'campaign_gm', 'controller'] as const;
export type NpcRecipientKind = (typeof NPC_RECIPIENT_KINDS)[number];
export const toNpcRecipientKind = (value: unknown): NpcRecipientKind | null =>
  (NPC_RECIPIENT_KINDS as readonly unknown[]).includes(value) ? (value as NpcRecipientKind) : null;

/** Plaintext settings of an NPC (campaign_npcs) */
export interface NpcSettings {
  revealed: boolean;
  /** The member the NPC is assigned to */
  controllerId: string | null;
  /** The controller may play the sheet */
  canPlay: boolean;
  combat: NpcCombat;
}

export interface NpcGrantKey {
  recipientKind: NpcRecipientKind;
  /** Campaign or DM key version; null for controller grants */
  campaignKeyVersion: number | null;
  wrappedKey: string;
}

export interface NpcSection {
  envelope: SectionEnvelope;
  /** Who sealed this revision */
  signedBy: string | null;
  grants: NpcGrantKey[];
  /** Only when who sealed it deleted their account */
  origin?: Origin;
}

export interface NpcRecord {
  id: string;
  publicId: string;
  status: CharacterStatus;
  keyVersion: number;
  campaignId: string;
  ownerId: string;
  createdAt: string;
  /** Last change of the sheet or the settings */
  updatedAt: string;
  settings: NpcSettings;
  sections: Partial<Record<CharacterSectionName, NpcSection>>;
}

export interface NpcListResponse {
  records: NpcRecord[];
  /** Signing keys of everyone who sealed a section */
  signers: Record<string, SigningPublicKeys | null>;
  /** DM roles of the campaign: the signers accepted for every section */
  dmIds: string[];
  /** DM roles only: public encryption keys of the members, for assigning NPCs */
  memberKeys: Record<string, HybridPublicKeys | null>;
}

/** Grant rows a DM role stores for an NPC */
export interface NpcGrantWrite {
  section: CharacterSectionName;
  recipientKind: NpcRecipientKind;
  /** Campaign or DM key version for campaign grants */
  campaignKeyVersion?: number;
  wrappedKey: string;
}

/** POST /api/campaigns/<id>/npcs/<npcId> */
export type NpcAction =
  | { action: 'section'; section: CharacterSectionName; envelope: SectionEnvelope; dmWrappedKey?: string; dmKeyVersion?: number; leaving?: true }
  | { action: 'grants'; grants: NpcGrantWrite[] }
  | { action: 'reseal'; section: CharacterSectionName; envelope: SectionEnvelope; grants: NpcGrantWrite[] }
  | { action: 'reveal'; revealed: boolean }
  | { action: 'controller'; userId: string | null; canPlay: boolean }
  | { action: 'combat'; combat: NpcCombat }
  | { action: 'status'; status: CharacterStatus }
  | { action: 'storyChecked'; revision: number };

// Response parsers (audit fix plan WP-21, F-A5-11)
const npcRecordWire: Parser<NpcRecord> = obj({
  id: str,
  publicId: str,
  status: oneOf(CHARACTER_STATUSES),
  keyVersion: int,
  campaignId: str,
  ownerId: str,
  createdAt: str,
  updatedAt: str,
  settings: obj({ revealed: bool, controllerId: nullable(str), canPlay: bool, combat: oneOf(NPC_COMBAT_KINDS) }),
  sections: sectionMap(
    obj(
      {
        envelope: envelopeWire,
        signedBy: nullable(str),
        grants: arr(obj({ recipientKind: oneOf(NPC_RECIPIENT_KINDS), campaignKeyVersion: nullable(int), wrappedKey: str })),
      },
      { origin: originWire },
    ),
  ),
});

export const npcListWire: Parser<NpcListResponse> = looseObject({
  records: arr(npcRecordWire),
  signers: record(nullable(signingKeysWire)),
  dmIds: arr(str),
  memberKeys: record(nullable(hybridKeysWire)),
});
