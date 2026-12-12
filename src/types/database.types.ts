import type { Json } from './supabase.generated';
import type { CampaignImageUse, ImageCrops } from '../lib/images/crop';
import type { CampaignCharacterRules } from '../lib/campaign/rules';
export type { Json };

export type CampaignRole = 'owner' | 'co_owner' | 'dm' | 'player' | 'guest';

export type VaultType = 'password_argon2id' | 'passkey_prf' | 'recovery_seed' | 'blinded_escrow';
export type DeviceHandshakeStatus = 'pending' | 'approved' | 'rejected' | 'expired';
export type CampaignMessageType = 'chat' | 'roll' | 'handout';

export interface UserKeyVault {
  id: string;
  user_id: string;
  vault_type: VaultType;
  encrypted_private_key: string;
  kdf_salt: string;
  kdf_iterations: number;
  created_at: string;
  updated_at: string;
}

/**
 * `campaign`: the campaign key every member holds.
 * `dm`: the DM key, only for owner, co-owner and DM (DM secrets, DM grants of characters).
 */
/** How long campaign messages are kept (never longer than 30 days) */
export type MessageRetentionMode = 'days' | 'sessions' | 'unlimited';
export const MESSAGE_RETENTION_MODES: readonly MessageRetentionMode[] = ['days', 'sessions', 'unlimited'];
export const toMessageRetentionMode = (value: unknown): MessageRetentionMode =>
  MESSAGE_RETENTION_MODES.includes(value as MessageRetentionMode) ? (value as MessageRetentionMode) : 'days';

/** Who a quota charge belongs to */
export type StorageSubjectType = 'user' | 'campaign';

export type CampaignKeyKind = 'campaign' | 'dm';
export const CAMPAIGN_KEY_KINDS: readonly CampaignKeyKind[] = ['campaign', 'dm'];

/** Narrows `campaign_keys.key_kind`; null for anything unexpected. */
export const toCampaignKeyKind = (value: unknown): CampaignKeyKind | null =>
  CAMPAIGN_KEY_KINDS.includes(value as CampaignKeyKind) ? (value as CampaignKeyKind) : null;

/** `campaign_content.kind`: what a content row holds (plaintext, so lists can filter) */
export const CAMPAIGN_CONTENT_KINDS = [
  'commoner',
  'creature',
  'spell',
  'item',
  'class',
  'subclass',
  'species',
  'background',
  'feat',
  'note',
  'ruleset',
  'party',
  /** The DM's ledger of Experience Points and granted levels, one per campaign (level-up plan L5) */
  'advancements',
  /** The campaign's currencies and coins, one per campaign (phase P2c) */
  'currencies',
  /** A wiki entry of the codex (phase P3) */
  'wiki',
  /** A secret passage of a wiki entry, readable by its audience only (phase P4) */
  'wiki_fragment',
  /** A comment on a wiki entry, written by any member (phase P4c) */
  'wiki_comment',
  /** A prepared encounter, DM-only (phase P5c) */
  'encounter',
  /** A party journal entry, written by any member (alpha A4) */
  'journal',
  /** A comment on a party journal entry (alpha A4) */
  'journal_comment',
  /** An entry of the world register: place, organization or person (phase W0) */
  'world',
  'calendar',
  /** A session folder of the planning module (phase P, DM roles) */
  'plan_folder',
  /** An entry in a planning folder (phase P, DM roles) */
  'plan_entry',
  /** Item condition settings of the campaign (phase L, DM roles write) */
  'item_conditions',
  /** A quest (phase Q, DM roles write; audience like wiki entries) */
  'quest',
  /** Hidden objectives and DM notes of a quest (phase Q, DM roles only) */
  'quest_secret',
  /** A shop with merchant, prices and stock (phase H, DM roles write; audience like wiki entries) */
  'shop',
  /** Merchant cash, DM notes and the trade journal of a shop (phase H, DM roles only) */
  'shop_secret',
  /** What members outside a quest's audience see: hint and category (phase Q2) */
  'quest_veil',
  /** A secret passage of a quest or journal text for an audience (phase Q2) */
  'text_fragment',
  /** Quest categories of the campaign (phase Q2, DM roles write) */
  'quest_settings',
  /** DM-only links of a world person to an NPC sheet and a stat block (questions 7 and 17) */
  'world_secret',
] as const;
export type CampaignContentKind = (typeof CAMPAIGN_CONTENT_KINDS)[number];

/** `campaign_party_members.status`: a player's request or an accepted membership (plan section 7.10) */
export const PARTY_MEMBER_STATUSES = ['requested', 'active'] as const;
export type PartyMemberStatus = (typeof PARTY_MEMBER_STATUSES)[number];
export const toPartyMemberStatus = (value: unknown): PartyMemberStatus | null =>
  (PARTY_MEMBER_STATUSES as readonly unknown[]).includes(value) ? (value as PartyMemberStatus) : null;

/** Kinds a DM may unlock as character options (plan section 7.9) */
export const CHARACTER_OPTION_KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'spell', 'item'] as const satisfies readonly CampaignContentKind[];
export type CharacterOptionKind = (typeof CHARACTER_OPTION_KINDS)[number];

/** `campaign_content.visibility`: 'party' all members, 'gm' DM roles, 'selected' DM roles and chosen members */
export const CAMPAIGN_CONTENT_VISIBILITIES = ['party', 'gm', 'selected'] as const;
export type CampaignContentVisibility = (typeof CAMPAIGN_CONTENT_VISIBILITIES)[number];

/** Narrows `campaign_content.kind`; null for anything unexpected. Catalog indexes written before the rename still say 'npc'. */
export const toCampaignContentKind = (value: unknown): CampaignContentKind | null =>
  value === 'npc' ? 'commoner' : (CAMPAIGN_CONTENT_KINDS as readonly unknown[]).includes(value) ? (value as CampaignContentKind) : null;

/** Narrows `campaign_content.visibility`; null for anything unexpected. */
export const toCampaignContentVisibility = (value: unknown): CampaignContentVisibility | null =>
  (CAMPAIGN_CONTENT_VISIBILITIES as readonly unknown[]).includes(value) ? (value as CampaignContentVisibility) : null;

export interface CampaignSocialRecoverySettings {
  id: string;
  campaign_id: string;
  user_id: string;
  is_enabled: boolean;
  threshold_k: number;
  total_shards_n: number;
  updated_at: string;
}

export interface CampaignSocialRecoveryShard {
  id: string;
  campaign_id: string;
  owner_user_id: string;
  trustee_user_id: string;
  encrypted_shard: string;
  created_at: string;
}

export interface DeviceHandshakeRequest {
  id: string;
  user_id: string;
  ephemeral_public_key: string;
  encrypted_payload: string | null;
  status: DeviceHandshakeStatus;
  expires_at: string;
  created_at: string;
}

export interface CampaignMessage {
  id: string;
  campaign_id: string;
  sender_id: string;
  encrypted_content: string;
  iv: string;
  message_type: CampaignMessageType;
  created_at: string;
}

export interface CampaignSecret {
  id: string;
  campaign_id: string;
  creator_id: string;
  title: string;
  encrypted_content: string;
  iv: string;
  created_at: string;
  updated_at: string;
}

/** Type alias (not interface) so it stays assignable to the jsonb Json type. */
export type CampaignModules = {
  battlemaps: boolean;
  audio: boolean;
  codex: boolean;
  handouts: boolean;
  /** Encounters and their events in the cockpit (phase P5) */
  encounters: boolean;
  /** Party and private journals, session timeline and cockpit notes (alpha A4) */
  journal: boolean;
  /** Session folders with linked sections for DM roles (phase P) */
  planning: boolean;
  /** Quests with contractors, objectives and rewards (phase Q) */
  quests: boolean;
  /** Shops with merchants, prices, stock and haggling (phase H) */
  shops: boolean;
};


export interface CampaignMember {
  id: string;
  campaign_id: string;
  user_id: string;
  role: CampaignRole;
  joined_at: string;
}

export interface Campaign {
  id: string;
  /** Compact 10-character code used in browser URLs (/campaigns/<public_id>). */
  public_id: string;
  owner_id: string;
  title: string;
  description?: string | null;
  languages: string[];
  thumbnail_url?: string | null;
  /** Crops of the image per use (phase F8) */
  thumbnail_crops: ImageCrops<CampaignImageUse>;
  message_retention_mode: MessageRetentionMode;
  message_retention_days: number;
  message_retention_sessions: number;
  log_retention_mode: MessageRetentionMode;
  log_retention_days: number;
  log_retention_sessions: number;
  modules: CampaignModules;
  character_rules: CampaignCharacterRules;
  is_suspended: boolean;
  suspension_reason?: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

/** Roles an invite link may grant; ownership roles are never handed out by link. */
export type InviteRole = 'dm' | 'player' | 'guest';

export interface CampaignInvite {
  id: string;
  campaign_id: string;
  /** Uppercase Crockford Base32 without separator, shown as XXXXX-XXXXX. */
  code: string;
  role: InviteRole;
  created_by: string | null;
  expires_at: string;
  max_uses: number | null;
  use_count: number;
  revoked_at: string | null;
  created_at: string;
}

export interface CampaignInvitePreview {
  campaign_title: string;
  campaign_thumbnail_url: string | null;
  /** Raw crops; narrow with parseImageCrops */
  campaign_thumbnail_crops: Json;
  role: InviteRole;
  expires_at: string;
  already_member: boolean;
  campaign_public_id: string | null;
}

export interface SystemSettings {
  id: number;
  auth_enabled: boolean;
  password_auth_allowed: boolean;
  mfa_enforced_globally: boolean;
  registration_open: boolean;
  maintenance_mode: boolean;
  maintenance_message?: string | null;
  updated_at: string;
  updated_by?: string | null;
}

export interface AdminAuditLog {
  id: string;
  admin_id: string;
  action: string;
  target_type: 'user' | 'campaign' | 'system';
  target_id?: string | null;
  metadata: Record<string, any>;
  ip_address?: string | null;
  created_at: string;
}

/**
 * Supabase client schema, generated from the live database
 * (see ./supabase.generated.ts). Text columns with CHECK constraints such as
 * campaign_members.role come back as string; narrow them with the domain
 * types above (CampaignRole, InviteRole, ...).
 */
export type { Database, Tables, TablesInsert, TablesUpdate } from './supabase.generated';
