/**
 * Realtime change signals ([ARCH-5]): the tables that broadcast
 * `{ table, op, campaign }` and the strict parser the SSE relay and the
 * islands share. Signals never carry row data.
 */
import { isObject, isUuid, objectWith } from '../validate';
/**
 * Change signals sent by the database trigger private.broadcast_change()
 * (migration realtime_broadcasts). A signal names the table and operation,
 * never row data; clients reload through the API.
 */
export const REALTIME_TABLES = [
  'campaigns',
  'campaign_keys',
  'campaign_members',
  'campaign_crown_requests',
  'characters',
  'character_approvals',
  'character_key_grants',
  'campaign_content',
  'campaign_party_members',
  'character_proposals',
  'character_edits',
  'notifications',
  'campaign_messages',
  'campaign_logs',
  'campaign_inactive_characters',
  'campaign_party_settings',
  'campaign_party_votes',
  'campaign_inventory_entries',
  'campaign_npcs',
  'wiki_editors',
  'campaign_encounters',
  'campaign_encounter_events',
  'campaign_encounter_bookings',
  'campaign_encounter_loot',
  'campaign_sessions',
  'campaign_quest_acceptances',
  'campaign_trades',
  'character_play_requests',
  'character_repair_offers',
  'campaign_assistant_consents',
  'campaign_document_seals',
  'campaign_document_steps',
  'campaign_map_drawings',
  'campaign_map_fogs',
  'campaign_map_views',
  'campaign_map_boards',
  'campaign_map_figures',
  'campaign_rests',
  'campaign_rest_characters',
] as const;

export type RealtimeTable = (typeof REALTIME_TABLES)[number];
export type RealtimeOp = 'INSERT' | 'UPDATE' | 'DELETE';

export interface ChangeSignal {
  table: RealtimeTable;
  op: RealtimeOp;
  /** Campaign the row belongs to, null for rows outside a campaign */
  campaign: string | null;
}

const OPS: readonly RealtimeOp[] = ['INSERT', 'UPDATE', 'DELETE'];

/** Strict parser; anything else is dropped. */
export function parseChangeSignal(value: unknown): ChangeSignal | null {
  if (!isObject(value)) return null;
  const { table, op, campaign } = value;
  if (!(REALTIME_TABLES as readonly unknown[]).includes(table)) return null;
  if (!(OPS as readonly unknown[]).includes(op)) return null;
  if (campaign !== null && campaign !== undefined && !isUuid(campaign)) return null;
  return { table: table as RealtimeTable, op: op as RealtimeOp, campaign: (campaign as string | null | undefined) ?? null };
}

/** Build ids: commit prefix (deploy) or base-36 time (other builds) */
const BUILD_ID = /^[0-9a-z]{1,40}$/;

/**
 * The build this page runs (session one feedback plan, S0b). Tests run
 * without Vite's `define`, so the id is read lazily.
 */
export function ownBuild(): string {
  return typeof __REALM_BUILD__ === 'string' ? __REALM_BUILD__ : 'test';
}

/** Strict parser of the `build` event the SSE relay sends first: `{ id }` */
export function parseBuildSignal(value: unknown): string | null {
  const signal = objectWith(value, ['id']);
  return signal && typeof signal.id === 'string' && BUILD_ID.test(signal.id) ? signal.id : null;
}
