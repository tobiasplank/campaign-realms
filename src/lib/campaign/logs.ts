/**
 * Campaign log (plan 20261208_plan_campaign_logs_and_storage.md): a fixed
 * area of every campaign, written by database triggers. The server stores
 * ids, category, severity and an event code in plaintext; the actor's client
 * may add details once, encrypted with the campaign key, and raise the
 * severity (never below the event's floor).
 *
 * This module holds the codes, the strict parsers, the filter and sort
 * options shared by the API route and the islands, the summary of a changed
 * build and the browser side of loading and enriching entries.
 */
import { encryptCampaignMessage, decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { multiclassesOf } from '../rules/srd521/multiclass';
import type { CharacterBuild } from '../rules/srd521/types';
import { ensureCampaignKeys } from './keys';
import { LOG_SEVERITIES, isLogSeverity, type LogSeverity } from './logSeverity';
import { isObject, UUID } from '../validate';
import { fetchWire } from '../api/client';
import type { TranslationDictionary } from '../../i18n/en';
import { addressed, readerOf } from '../ui/address';
import { arr, bool, int, looseObject, nullable, obj, oneOf, record, str, type Parser } from '../api/wire';

export { LOG_SEVERITIES, isLogSeverity, type LogSeverity };

export const LOG_CATEGORIES = ['character', 'approval', 'proposal', 'advancement', 'membership', 'party', 'inventory', 'npc', 'wiki', 'encounter', 'journal', 'item', 'quest', 'shop'] as const;
export type LogCategory = (typeof LOG_CATEGORIES)[number];

/** What the log's column offers; every category stands in exactly one group */
export const LOG_GROUPS = {
  characters: ['character', 'approval', 'proposal', 'advancement', 'npc'],
  party: ['membership', 'party'],
  goods: ['inventory', 'item', 'shop'],
  play: ['encounter', 'quest'],
  knowledge: ['wiki', 'journal'],
} as const satisfies Record<string, readonly LogCategory[]>;
export type LogGroupId = keyof typeof LOG_GROUPS;
export const LOG_GROUP_IDS = Object.keys(LOG_GROUPS).flatMap((id) => (isLogGroup(id) ? [id] : []));
function isLogGroup(id: string): id is LogGroupId {
  return id in LOG_GROUPS;
}

/** The group a filter stays in; null for everything, `mixed` when an address asks for categories of several */
export function logGroupOf(categories: readonly LogCategory[]): LogGroupId | 'mixed' | null {
  if (categories.length === 0) return null;
  return LOG_GROUP_IDS.find((id) => categories.every((category) => LOG_GROUPS[id].some((entry) => entry === category))) ?? 'mixed';
}

export const LOG_EVENTS = [
  'character.submitted',
  'character.left',
  'character.sheet_changed',
  'character.story_changed',
  'character.card_changed',
  'character.deactivated',
  'character.reactivated',
  'character.handed_over',
  'character.edited',
  'character.edit_taken',
  'character.edit_declined',
  'approval.granted',
  'proposal.sent',
  'proposal.answered',
  'advancement.requested',
  'member.joined',
  'member.role_changed',
  'member.left',
  'crown.silver_given',
  'crown.silver_taken_back',
  'crown.silver_lost',
  'crown.requested',
  'crown.withdrawn',
  'crown.refused',
  'crown.request_ended',
  'crown.passed',
  'crown.taken_over',
  'crown.inherited',
  'party.requested',
  'party.accepted',
  'party.left',
  'party.deactivated',
  'party.reactivated',
  'party.leader_appointed',
  'party.leader_elected',
  'party.leader_removed',
  'party.deputy_appointed',
  'party.deputy_removed',
  'inventory.dm_changed',
  'inventory.exchanged',
  'inventory.used',
  'inventory.recovered',
  'inventory.text_changed',
  'inventory.item_requested',
  'inventory.item_given',
  'inventory.item_declined',
  'inventory.undone',
  'inventory.party_changed',
  'inventory.deposited',
  'inventory.withdrawal_requested',
  'inventory.withdrawal_decided',
  'inventory.leader_distributed',
  'inventory.trade_offered',
  'inventory.trade_accepted',
  'inventory.trade_declined',
  'inventory.transfer_confirmed',
  'inventory.transfer_declined',
  'inventory.gift_booked',
  'npc.created',
  'npc.deleted',
  'npc.revealed',
  'npc.hidden',
  'npc.assigned',
  'npc.unassigned',
  'npc.converted',
  'wiki.created',
  'wiki.changed',
  'wiki.deleted',
  'wiki.commented',
  'encounter.started',
  'encounter.paused',
  'encounter.resumed',
  'encounter.ended',
  'journal.created',
  'journal.commented',
  'item.repaired',
  'item.repair_requested',
  'quest.offered',
  'quest.accepted',
  'quest.completed',
  'quest.failed',
  'quest.abandoned',
  'quest.void',
  'quest.expired',
  'quest.acceptance_withdrawn',
  'shop.requested',
  'shop.booked',
  'shop.declined',
  'shop.undone',
  'shop.moved',
  'assistant.enabled',
  'assistant.disabled',
  'assistant.consented',
  'assistant.withdrawn',
] as const;
export type LogEvent = (typeof LOG_EVENTS)[number];

/** From which severity a DM role is notified; 'none' turns log notifications off */
export const LOG_NOTIFY_LEVELS = ['error', 'warning', 'info', 'none'] as const;
export type LogNotifyLevel = (typeof LOG_NOTIFY_LEVELS)[number];

export const LOG_SORTS = ['newest', 'oldest', 'severity', 'category'] as const;
export type LogSort = (typeof LOG_SORTS)[number];

/** Entries per page of the API */
export const LOG_PAGE_SIZE = 50;
/** Highest offset the API accepts: the log keeps at most 20 000 entries */
export const LOG_MAX_OFFSET = 20_000;

const includes = <T extends string>(list: readonly T[], value: unknown): value is T => list.includes(value as T);
export const isLogCategory = (value: unknown): value is LogCategory => includes(LOG_CATEGORIES, value);
export const isLogEvent = (value: unknown): value is LogEvent => includes(LOG_EVENTS, value);
export const isLogNotifyLevel = (value: unknown): value is LogNotifyLevel => includes(LOG_NOTIFY_LEVELS, value);
export const isLogSort = (value: unknown): value is LogSort => includes(LOG_SORTS, value);

const RANK: Record<LogSeverity, number> = { info: 1, warning: 2, error: 3 };
export const severityRank = (severity: LogSeverity): number => RANK[severity];

/** Whether an entry of `severity` notifies someone with `level` */
export const notifies = (severity: LogSeverity, level: LogNotifyLevel): boolean => level !== 'none' && RANK[severity] >= RANK[level];

// ---------------------------------------------------------------------------
// Filter
// ---------------------------------------------------------------------------

export interface LogFilter {
  /** Empty: all severities */
  severities: LogSeverity[];
  /** Empty: all categories */
  categories: LogCategory[];
  /** Entries a member did, that are about them or their characters */
  player: string | null;
  sort: LogSort;
}

export const DEFAULT_LOG_FILTER: LogFilter = { severities: [], categories: [], player: null, sort: 'newest' };

const csv = <T extends string>(value: string | null, check: (item: unknown) => item is T): T[] =>
  [...new Set((value ?? '').split(',').filter(check))];

/** Reads a filter from query parameters; unknown values are dropped */
export function parseLogFilter(params: URLSearchParams): LogFilter {
  const player = params.get('player');
  const sort = params.get('sort');
  return {
    severities: csv(params.get('severity'), isLogSeverity),
    categories: csv(params.get('category'), isLogCategory),
    player: player && UUID.test(player) ? player.toLowerCase() : null,
    sort: isLogSort(sort) ? sort : 'newest',
  };
}

/** Query parameters of a filter; defaults are left out */
export function logFilterParams(filter: LogFilter, offset = 0): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.severities.length > 0) params.set('severity', filter.severities.join(','));
  if (filter.categories.length > 0) params.set('category', filter.categories.join(','));
  if (filter.player) params.set('player', filter.player);
  if (filter.sort !== 'newest') params.set('sort', filter.sort);
  if (offset > 0) params.set('offset', String(offset));
  return params;
}

/** A timestamp for `?after=` in ISO form, or null when it isn't one */
export function parseLogAfter(value: string): string | null {
  if (value.length > 40 || !/^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** Columns and directions the API orders by; the time breaks ties */
export function logOrder(sort: LogSort): { column: 'created_at' | 'severity_rank' | 'category_rank'; ascending: boolean }[] {
  const newest = { column: 'created_at' as const, ascending: false };
  switch (sort) {
    case 'oldest':
      return [{ column: 'created_at', ascending: true }];
    case 'severity':
      return [{ column: 'severity_rank', ascending: false }, newest];
    case 'category':
      return [{ column: 'category_rank', ascending: true }, newest];
    default:
      return [newest];
  }
}

// ---------------------------------------------------------------------------
// Details
// ---------------------------------------------------------------------------

export const LOG_DETAILS_VERSION = 1;
const MAX_TEXT = 200;
const MAX_LIST = 20;

/** A choice slot whose picks changed, with display names as the actor saw them */
export interface LogSlotChange {
  slot: string;
  added: string[];
  removed: string[];
}

/** Decrypted details of an entry */
export interface LogDetails {
  v: typeof LOG_DETAILS_VERSION;
  /** The character's name when the entry was written */
  character?: string;
  level?: { from: number; to: number };
  changes?: LogSlotChange[];
  companions?: { from: number; to: number };
  /** Rule violations and conflicts with the campaign rules, as the actor's client found them */
  issues?: string[];
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= MAX_TEXT;
const isTextList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= MAX_LIST && value.every(isText);
const isCount = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;

function parseRange(value: unknown, max: number): { from: number; to: number } | null {
  if (!isObject(value)) return null;
  const { from, to } = value;
  return isCount(from, max) && isCount(to, max) ? { from, to } : null;
}

/** Validates decrypted details; null when they aren't details of this version */
export function parseLogDetails(value: unknown): LogDetails | null {
  if (!isObject(value)) return null;
  const { v, character, level, changes, companions, issues } = value;
  if (v !== LOG_DETAILS_VERSION) return null;
  const details: LogDetails = { v };
  if (character !== undefined) {
    if (!isText(character)) return null;
    details.character = character;
  }
  if (level !== undefined) {
    const range = parseRange(level, 20);
    if (!range) return null;
    details.level = range;
  }
  if (companions !== undefined) {
    const range = parseRange(companions, 100);
    if (!range) return null;
    details.companions = range;
  }
  if (changes !== undefined) {
    if (!Array.isArray(changes) || changes.length > MAX_LIST) return null;
    const parsed: LogSlotChange[] = [];
    for (const change of changes) {
      if (!isObject(change)) return null;
      const { slot, added, removed } = change;
      if (!isText(slot) || !isTextList(added) || !isTextList(removed)) return null;
      parsed.push({ slot, added, removed });
    }
    details.changes = parsed;
  }
  if (issues !== undefined) {
    if (!isTextList(issues)) return null;
    details.issues = issues;
  }
  return details;
}

/** Cuts texts and lists to the sizes the parser accepts */
export function clampLogDetails(details: LogDetails): LogDetails {
  const text = (value: string) => value.slice(0, MAX_TEXT);
  const list = (values: string[]) => values.filter((value) => value.length > 0).slice(0, MAX_LIST).map(text);
  const result: LogDetails = { v: LOG_DETAILS_VERSION };
  if (details.character) result.character = text(details.character);
  if (details.level) result.level = details.level;
  if (details.companions) result.companions = details.companions;
  const changes = (details.changes ?? [])
    .map((change) => ({ slot: text(change.slot), added: list(change.added), removed: list(change.removed) }))
    .filter((change) => change.slot.length > 0 && (change.added.length > 0 || change.removed.length > 0))
    .slice(0, MAX_LIST);
  if (changes.length > 0) result.changes = changes;
  const issues = list(details.issues ?? []);
  if (issues.length > 0) result.issues = issues;
  return result;
}

// ---------------------------------------------------------------------------
// Changes of a build
// ---------------------------------------------------------------------------

/** Raw changes between two builds: references and choice values, no names */
export interface BuildChanges {
  level: { from: number; to: number } | null;
  /** Fields with a single reference (`class`, `species`, `background`, `multiclass`) and choice slots */
  slots: { id: string; added: string[]; removed: string[] }[];
}

const difference = (a: readonly string[], b: readonly string[]): string[] => a.filter((value) => !b.includes(value));

/** What changed from `before` to `after`; `before` null: everything is new */
export function buildChanges(before: CharacterBuild | null, after: CharacterBuild): BuildChanges {
  const fields = (build: CharacterBuild | null): Map<string, string[]> => {
    const map = new Map<string, string[]>();
    if (!build) return map;
    for (const key of ['class', 'species', 'background'] as const) {
      const value = build[key];
      if (typeof value === 'string') map.set(key, [value]);
    }
    const multiclasses = multiclassesOf(build).map((entry) => entry.class);
    if (multiclasses.length > 0) map.set('multiclass', multiclasses);
    for (const [id, values] of Object.entries(build.choices)) map.set(id, values);
    return map;
  };
  const old = fields(before);
  const next = fields(after);
  const slots: BuildChanges['slots'] = [];
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    const added = difference(next.get(id) ?? [], old.get(id) ?? []);
    const removed = difference(old.get(id) ?? [], next.get(id) ?? []);
    if (added.length > 0 || removed.length > 0) slots.push({ id, added, removed });
  }
  return { level: before && before.level !== after.level ? { from: before.level, to: after.level } : null, slots };
}

// ---------------------------------------------------------------------------
// Browser: loading, enriching, notification level
// ---------------------------------------------------------------------------

/** An entry as the API returns it */
export interface LogEnvelope {
  id: string;
  actorId: string | null;
  subjectUserId: string | null;
  characterId: string | null;
  /** The wiki entry an entry is about (wiki.created, wiki.changed) */
  contentId: string | null;
  /** The encounter an entry is about (encounter.started, .paused, .resumed, .ended) */
  encounterId: string | null;
  category: LogCategory;
  severity: LogSeverity;
  event: LogEvent;
  createdAt: string;
  keyVersion: number | null;
  iv: string | null;
  ciphertext: string | null;
}

export interface LogPage {
  entries: LogEnvelope[];
  /** Display names of actors and members the entries name */
  people: Record<string, string>;
  hasMore: boolean;
  /** The caller's own notification level */
  notifyLevel: LogNotifyLevel;
}

/** An entry as the log shows it */
export interface LogEntry extends Omit<LogEnvelope, 'keyVersion' | 'iv' | 'ciphertext'> {
  details: LogDetails | null;
}

export class CampaignLogError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'CampaignLogError';
  }
}

const call = <T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T> =>
  fetchWire(url, init, parser, (status, message) => new CampaignLogError(status, message ?? 'request failed'), { requireSuccess: true });

const logPageWire = looseObject({
  entries: arr(
    obj({
      id: str,
      actorId: nullable(str),
      subjectUserId: nullable(str),
      characterId: nullable(str),
      contentId: nullable(str),
      encounterId: nullable(str),
      category: oneOf(LOG_CATEGORIES),
      severity: oneOf(LOG_SEVERITIES),
      event: str,
      createdAt: str,
      keyVersion: nullable(int),
      iv: nullable(str),
      ciphertext: nullable(str),
    }),
  ),
  people: record(str),
  hasMore: bool,
  notifyLevel: oneOf(LOG_NOTIFY_LEVELS),
});

/**
 * A page of the log; details of an older key version or that don't parse are
 * left out, and so are entries of events this page doesn't know: it may be
 * older than the server. `next` is where the next page starts.
 */
export async function loadLogPage(
  campaignId: string,
  identity: Identity,
  filter: LogFilter,
  offset = 0,
  after: string | null = null,
): Promise<Omit<LogPage, 'entries'> & { entries: LogEntry[]; next: number }> {
  const params = logFilterParams(filter, offset);
  if (after) params.set('after', after);
  const page = await call(`/api/campaigns/${campaignId}/logs?${params}`, undefined, logPageWire);
  const needsKey = page.entries.some((entry) => entry.ciphertext !== null);
  const campaignKey = needsKey ? (await ensureCampaignKeys(campaignId, identity)).keys.campaign : null;
  const entries: LogEntry[] = [];
  for (const { keyVersion, iv, ciphertext, event, ...entry } of page.entries) {
    if (!isLogEvent(event)) continue;
    let details: LogDetails | null = null;
    if (campaignKey && ciphertext && iv && keyVersion === campaignKey.version) {
      try {
        details = parseLogDetails(await decryptCampaignMessage(campaignKey.key, ciphertext, iv));
      } catch {
        // Damaged or foreign ciphertext: shown without details
      }
    }
    entries.push({ ...entry, event, details });
  }
  return { entries, people: page.people, hasMore: page.hasMore, notifyLevel: page.notifyLevel, next: offset + page.entries.length };
}

/**
 * Adds details to the caller's own fresh entry and sets its severity (at
 * least the event's floor). Encrypted with the current campaign key.
 */
export async function enrichLog(campaignId: string, logId: string, identity: Identity, severity: LogSeverity, details: LogDetails): Promise<void> {
  const campaignKey = (await ensureCampaignKeys(campaignId, identity)).keys.campaign;
  if (!campaignKey) throw new CampaignLogError(409, 'campaign key missing');
  const clamped = clampLogDetails(details);
  if (!parseLogDetails(clamped)) throw new CampaignLogError(400, 'invalid details');
  const { ciphertext, iv } = await encryptCampaignMessage(campaignKey.key, clamped);
  await call(`/api/campaigns/${campaignId}/logs/${logId}/enrich`, {
    method: 'POST',
    body: JSON.stringify({ severity, keyVersion: campaignKey.version, iv, ciphertext }),
  }, looseObject({}));
}

export async function setLogNotifyLevel(campaignId: string, level: LogNotifyLevel): Promise<void> {
  await call(`/api/campaigns/${campaignId}/logs/notify`, { method: 'PUT', body: JSON.stringify({ level }) }, looseObject({}));
}

/** Ids as one text that only changes when they do */
const idText = (ids: readonly (string | null)[]): string => [...new Set(ids.filter((id) => id !== null))].sort().join(' ');

/** The content that entries of a category name */
export const contentIdsOf = (entries: readonly Pick<LogEntry, 'category' | 'contentId'>[], category: LogEntry['category']): string =>
  idText(entries.map((entry) => (entry.category === category ? entry.contentId : null)));

/** The characters in entries that are none of the `known` ones, such as NPCs */
export const unnamedCharacterIds = (entries: readonly Pick<LogEntry, 'characterId'>[], known: ReadonlyMap<string, unknown>): string =>
  idText(entries.map(({ characterId }) => (characterId !== null && known.has(characterId) ? null : characterId)));

/** Names an entry's sentence needs; missing maps read as unknown */
export interface LogNames {
  /** Members by user id, as the log page answers them */
  people: Readonly<Record<string, string>>;
  /** Player characters and the NPCs the reader knows */
  characters: ReadonlyMap<string, string>;
  wikiTitles?: ReadonlyMap<string, string> | null;
  questTitles?: ReadonlyMap<string, string> | null;
  shopNames?: ReadonlyMap<string, string> | null;
  encounterTitles?: ReadonlyMap<string, string> | null;
}

/** Whose log it is: the member and their one character of the campaign, null with none or several (`readerOf`) */
export interface LogReader {
  userId: string;
  character: string | null;
}

/** The reader of a campaign's log; null for DM roles, who read names. Inactive characters count */
export function logReader(userId: string, isDm: boolean, characters: readonly { id: string; owner: { id: string } }[]): LogReader | null {
  if (isDm) return null;
  const own = new Set(characters.filter(({ owner }) => owner.id === userId).map(({ id }) => id));
  return { userId, character: readerOf(own, () => true) };
}

/** The sentence of an entry as the log shows it. With a `reader` it says "you" (`[I18N-7]`); DM roles and the assistant read names */
export function logText(entry: Pick<LogEntry, 'event' | 'actorId' | 'subjectUserId' | 'characterId' | 'contentId' | 'encounterId' | 'details'>, t: TranslationDictionary['campaignLogs'], names: LogNames, reader: LogReader | null = null): string {
  const values = {
    entry: (entry.contentId && names.wikiTitles?.get(entry.contentId)) || t.unknownEntry,
    quest: (entry.contentId && names.questTitles?.get(entry.contentId)) || t.unknownQuest,
    shop: (entry.contentId && names.shopNames?.get(entry.contentId)) || t.unknownShop,
    encounter: (entry.encounterId && names.encounterTitles?.get(entry.encounterId)) || t.unknownEncounter,
  };
  const people: Record<string, string> = {
    actor: (entry.actorId && names.people[entry.actorId]) || t.someone,
    member: (entry.subjectUserId && names.people[entry.subjectUserId]) || t.someone,
    character: (entry.characterId && names.characters.get(entry.characterId)) || entry.details?.character || t.unknownCharacter,
  };
  // Members and characters have ids of their own kind, so the roles stand for the ids
  const own = new Set([
    ...(reader && entry.actorId === reader.userId ? ['actor'] : []),
    ...(reader && entry.subjectUserId === reader.userId ? ['member'] : []),
    ...(reader?.character && entry.characterId === reader.character ? ['character'] : []),
  ]);
  return addressed(t.events[entry.event], { actor: 'actor', member: 'member', character: 'character' }, values, own, (role) => people[role]);
}
