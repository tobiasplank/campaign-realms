/**
 * Domain types over the generated Supabase schema: narrowed text columns
 * (roles, kinds, visibilities) with their `to*` helpers ([CODE-3]).
 */
import type { Json } from './supabase.generated';
import type { CampaignCrops } from '../lib/images/campaignCrops';
import type { CampaignCharacterRules } from '../lib/campaign/rules';
export type { Json };

/**
 * A member's role. The member row stores dm, player or guest; `owner` is the
 * DM who carries the gold crown (`campaigns.owner_id`), derived by
 * `campaignRoleOf` and never stored (plan
 * documentation/20261221_plan_next_stage/03_roles.md).
 */
export type CampaignRole = 'owner' | 'dm' | 'player' | 'guest';

export type CampaignMessageType = 'chat' | 'roll' | 'handout';

/**
 * `campaign`: the campaign key every member holds.
 * `dm`: the DM key, only for DMs (DM secrets, DM grants of characters).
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
  /** Places, ranks and memberships of organizations, persons and characters: one row for all members, one for DM roles */
  'world_ties',
  /** A language of the campaign's world, a character option (plan M7) */
  'language',
  /** What every member may read about an ended fight; id = the encounter's id (plan session one feedback, S1b) */
  'encounter_report',
  /** A quest board with place and show rule (plan F3, DM roles write) */
  'quest_board',
  /** Where parties and characters are (plan F3, one row, DM roles write) */
  'whereabouts',
  /** Title and note of a fight that hasn't ended (audit plan FB-5, DM roles write) */
  'encounter_note',
  /** The outside of a document: kind of paper, seal, what is written on it (plan 07, phase 2) */
  'document',
  /** The inside of a document; withheld by the server while its seal is whole (plan 07, phase 2) */
  'document_text',
  /** DM notes and folder of a document (plan 07, phase 2, DM roles only) */
  'document_secret',
  /** Which character carries a document, or whose chest it lies in; a new row with every step (plan 07, phase 3) */
  'document_place',
  /** What is secretly behind text items, and those left as they are (plan 06, one row, DM roles only) */
  'text_item_notes',
  /** A map: name, grid, scale and the places and key of its picture files (plan 09, DM roles write) */
  'map',
  /** Places and links of a map players must not know (plan 09, DM roles only) */
  'map_secret',
  /** The head of a drawn map: the key of its pieces in `campaign_map_pieces` (plan map drawing, step 2, DM roles only) */
  'map_drawing',
  /** The head of what a group sees of a map with fog: the keys of its pictures and of its row in `campaign_map_views` (plan map fog, DM roles write) */
  'map_view',
  /** The head of the figures on a map: which map, and the key of its row in `campaign_map_boards` (plan map figures, DM roles only) */
  'map_board',
  /** A means of travel the campaign made up; 'gm' until players may choose it (plan 10, step 1b, DM roles write) */
  'travel_means',
  /** What those who see a shop may read of a paper before buying it; the server removes it with every change of the paper (plan 07, stored only through `save_shop_paper`) */
  'shop_paper',
  /** A picture of a scene with the line below it and the DM's note (plan 07b, DM roles only) */
  'scene_picture',
  /** What lies on the table for everyone (plan 07b, one row, DM roles write) */
  'stage',
  /** The order pictures are to be shown in (plan 07b, one row, DM roles only) */
  'stage_queue',
  /** Which picture stands in which album (plan 20261229_plan_picture_albums.md, one row, DM roles only) */
  'picture_albums',
  /** What only DM roles note about an NPC (plan NPCs like characters, phase 1) */
  'npc_secret',
  /** What DM roles allow on a character's sheet although the check reports it; id = the character's id (DM roles write, read by them and its player) */
  'sheet_allowance',
] as const;
export type CampaignContentKind = (typeof CAMPAIGN_CONTENT_KINDS)[number];

/** `campaign_party_members.status`: a player's request or an accepted membership (plan section 7.10) */
export const PARTY_MEMBER_STATUSES = ['requested', 'active'] as const;
export type PartyMemberStatus = (typeof PARTY_MEMBER_STATUSES)[number];
export const toPartyMemberStatus = (value: unknown): PartyMemberStatus | null =>
  (PARTY_MEMBER_STATUSES as readonly unknown[]).includes(value) ? (value as PartyMemberStatus) : null;

/** `campaign_content.visibility`: 'party' all members, 'gm' DM roles, 'selected' DM roles and chosen members */
export const CAMPAIGN_CONTENT_VISIBILITIES = ['party', 'gm', 'selected'] as const;
export type CampaignContentVisibility = (typeof CAMPAIGN_CONTENT_VISIBILITIES)[number];

/** Narrows `campaign_content.kind`; null for anything unexpected. Catalog indexes written before the rename still say 'npc'. */
export const toCampaignContentKind = (value: unknown): CampaignContentKind | null =>
  value === 'npc' ? 'commoner' : (CAMPAIGN_CONTENT_KINDS as readonly unknown[]).includes(value) ? (value as CampaignContentKind) : null;

/** Narrows `campaign_content.visibility`; null for anything unexpected. */
export const toCampaignContentVisibility = (value: unknown): CampaignContentVisibility | null =>
  (CAMPAIGN_CONTENT_VISIBILITIES as readonly unknown[]).includes(value) ? (value as CampaignContentVisibility) : null;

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
  /** The table everyone looks at, and pictures of scenes (plan 07b) */
  presentation: boolean;
};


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
  thumbnail_crops: CampaignCrops;
  /** Painted banner shown without an image; narrow with campaignBanner */
  fallback_banner: string;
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
  /** Raw crops; narrow with parseCampaignCrops */
  campaign_thumbnail_crops: Json;
  /** Painted banner shown without a cover; narrow with campaignBanner */
  campaign_fallback_banner: string;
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

/**
 * Supabase client schema, generated from the live database
 * (see ./supabase.generated.ts). Text columns with CHECK constraints such as
 * campaign_members.role come back as string; narrow them with the domain
 * types above (CampaignRole, InviteRole, ...).
 */
export type { Database, Tables, TablesInsert, TablesUpdate } from './supabase.generated';
