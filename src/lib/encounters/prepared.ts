/**
 * Prepared encounters (phase P5c): DM-only campaign content of kind
 * 'encounter'. A participant names its source (an SRD monster by slug, a
 * campaign creature, an NPC, a player character or a whole adventuring
 * party by id), how many of it take part and on which side. Names are
 * resolved in the browser when the encounter is shown or started.
 *
 * The encounter overhaul (phase E1) adds optional fields: a description
 * players see, secret DM notes, a location in the world register
 * (`world:<id>`), tags and when it was last played. The version stays 1
 * (every campaign content payload carries v 1); the older `notes` field is
 * read as DM notes, and saving writes `dmNotes`.
 *
 * Phase E2 adds loot and XP: each opponent group may carry loot lines for
 * one of its creatures (`loot`; absent means "the gear of its stat block")
 * and an XP override per creature; the encounter has extra loot, a loot
 * mode (section 10 of the overhaul plan) and an optional XP total.
 *
 * Phase E3 adds the presentation: slides of an encrypted image (uploaded
 * like wiki images) and an optional text; a slide without text is a comic
 * panel. Encounters the assistant prepared carry its mark `ai` (plan
 * 20261215_plan_claude_mcp_server.md, D5).
 */
import { isDistance, isLead, isStrainFrom, PURSUIT_QUARRIES, type PursuitQuarry, type PursuitSettings } from './pursuit';
import { SURROUNDINGS } from './pursuitEvents';
import { isObject } from '../validate';
import { aligned } from './factionDraft';
import { parsePreparedFactions, parseRelations, FACTION_NAME_MAX, isFactionId, type PreparedFaction, type RelationEntry } from './factions';
import { campOf, ENCOUNTER_SIDES, type Camp, type EncounterSide } from './sides';
import { parseSlideImage, type SlideImage } from './slideImage';
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';
import { PARTICIPANT_LABEL_MAX } from './participantLabel';

export { campOf, ENCOUNTER_SIDES, type Camp, type EncounterSide } from './sides';
export type { SlideImage } from './slideImage';
export { PARTICIPANT_LABEL_MAX } from './participantLabel';

export const ENCOUNTER_PAYLOAD_VERSION = 1;
export const ENCOUNTER_NAME_MAX = 120;
export const ENCOUNTER_NOTES_MAX = 4000;
export const ENCOUNTER_DESCRIPTION_MAX = 4000;
export const ENCOUNTER_TAGS_MAX = 8;
export const ENCOUNTER_TAG_MAX = 40;
export const ENCOUNTER_PARTICIPANTS_MAX = 60;
export const PARTICIPANT_COUNT_MAX = 20;
/** Rounds a participant may come in later; the first is the start */
export const ARRIVAL_ROUNDS = { min: 2, max: 99 } as const;
export const LOOT_LINES_MAX = 40;
export const SLIDES_MAX = 10;
export const SLIDE_TEXT_MAX = 400;

export interface Slide {
  image: SlideImage;
  text?: string;
}
export const LOOT_QUANTITY_MAX = 999;
export const XP_MAX = 1_000_000;
export const COIN_MAX = 10_000_000;

/** How loot comes about (plan section 10): the generator at the end, its suggestion in the wizard, or only what the DM enters */
export const LOOT_MODES = ['auto', 'semi', 'manual'] as const;
export type LootMode = (typeof LOOT_MODES)[number];
export const DEFAULT_LOOT_MODE: LootMode = 'auto';

/** An item of loot (`srd:item:<slug>` or `campaign:<id>@<revision>`), with an optional condition stage */
export interface LootLine {
  ref: string;
  quantity: number;
  condition?: string;
}

export interface EncounterLoot {
  items?: LootLine[];
  /** Coins of the standard currency by denomination id */
  coins?: Record<string, number>;
}

export const PARTICIPANT_SOURCES = ['srd', 'creature', 'npc', 'pc', 'party'] as const;
export type ParticipantSource = (typeof PARTICIPANT_SOURCES)[number];

export interface PreparedParticipant {
  /** Stable key within the encounter */
  key: string;
  source: ParticipantSource;
  /** SRD slug, or the id of the creature, NPC, character or party */
  ref: string;
  /** How many take part (monsters and creatures; always 1 for others) */
  count: number;
  side: EncounterSide;
  /** Optional name shown instead of the source's name, e.g. "Bandit captain" */
  label?: string;
  /** Loot each of these creatures carries; absent: the gear of the stat block */
  loot?: LootLine[];
  /** XP of one of these creatures, instead of the stat block's */
  xp?: number;
  /** Id of its faction, whose side it has; absent without factions */
  faction?: string;
  /** The round it comes into the fight (latecomers.ts); absent: there from the start */
  arrives?: number;
  /** Players know from the start that it comes; characters and parties are never a secret */
  announced?: true;
}

export interface EncounterPayload extends AiMarked {
  v: typeof ENCOUNTER_PAYLOAD_VERSION;
  name: string;
  /** Shown to the players (lobby) */
  description?: string;
  /** Only DM roles read them */
  dmNotes?: string;
  /** Where the fight takes place: `world:<id>` */
  location?: string;
  /** Free tags for filtering, e.g. "Chapter 2" */
  tags?: string[];
  /** Presentation the players page through before the fight */
  slides?: Slide[];
  participants: PreparedParticipant[];
  /** Loot beside what the opponents carry */
  loot?: EncounterLoot;
  /** Absent: the default mode */
  lootMode?: LootMode;
  /** XP of the whole encounter, instead of the sum of its opponents */
  xp?: number;
  /** When a run of this encounter last ended (ISO time) */
  playedAt?: string;
  /** A pursuit instead of a fight (phase E6, house rule): it starts right away */
  pursuit?: PursuitSettings;
  /** Opponents stay hidden from players until a DM role unveils them (G7) */
  hideOpponents?: true;
  /** Hidden opponents show their creature type to players ("Unknown undead", plan 20261220 phase 8) */
  hideKind?: true;
  /** Factions beside the four sides (plan 20261221/05, phase 1); absent: the sides are all there is */
  factions?: PreparedFaction[];
  /** Relations between factions a DM role set; towards the players' faction the side says it */
  relations?: RelationEntry[];
}

/** `world:<id>` (same format as src/lib/world; checked here to keep content parsing free of import cycles) */
const WORLD_REF = /^world:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KEY = /^[a-z0-9-]{1,40}$/;
/** `srd:item:<slug>` or `campaign:<id>@<revision>`, as rules content names items */
const ITEM_REF = /^srd:item:[a-z0-9]+(?:-[a-z0-9]+)*$|^campaign:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}@\d{1,9}$/;
const STAGE = /^[a-z0-9_-]{1,40}$/;
const DENOMINATION = /^[a-z0-9_-]{1,20}$/;

/** Slides of a presentation (payload and the public `story` event) */
export function parseSlides(value: unknown): Slide[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > SLIDES_MAX) return null;
  const slides: Slide[] = [];
  for (const item of value) {
    if (!isObject(item)) return null;
    const { image, text, ...rest } = item;
    const parsed = parseSlideImage(image);
    if (Object.keys(rest).length > 0 || !parsed) return null;
    if (text !== undefined && !isText(text, SLIDE_TEXT_MAX)) return null;
    slides.push({ image: parsed, ...(text !== undefined ? { text: text as string } : {}) });
  }
  return slides;
}

const isArrivalRound = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= ARRIVAL_ROUNDS.min && Number(value) <= ARRIVAL_ROUNDS.max;
const isXp = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= XP_MAX;

function parseLootLine(value: unknown): LootLine | null {
  if (!isObject(value)) return null;
  const { ref, quantity, condition, ...rest } = value;
  if (Object.keys(rest).length > 0 || typeof ref !== 'string' || !ITEM_REF.test(ref)) return null;
  if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > LOOT_QUANTITY_MAX) return null;
  if (condition !== undefined && (typeof condition !== 'string' || !STAGE.test(condition))) return null;
  return { ref, quantity: quantity as number, ...(condition !== undefined ? { condition: condition as string } : {}) };
}

/** Loot lines; the same item and stage appear once */
export function parseLootLines(value: unknown): LootLine[] | null {
  if (!Array.isArray(value) || value.length > LOOT_LINES_MAX) return null;
  const lines = value.map(parseLootLine);
  if (lines.some((line) => line === null)) return null;
  const list = lines as LootLine[];
  return new Set(list.map((line) => `${line.ref}|${line.condition ?? ''}`)).size === list.length ? list : null;
}

export function parseCoins(value: unknown): Record<string, number> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.length > 10) return null;
  for (const [id, amount] of entries) if (!DENOMINATION.test(id) || !Number.isInteger(amount) || (amount as number) < 1 || (amount as number) > COIN_MAX) return null;
  return value as Record<string, number>;
}

function parseEncounterLoot(value: unknown): EncounterLoot | null {
  if (!isObject(value)) return null;
  const { items, coins, ...rest } = value;
  if (Object.keys(rest).length > 0) return null;
  const parsedItems = items === undefined ? undefined : parseLootLines(items);
  const parsedCoins = coins === undefined ? undefined : parseCoins(coins);
  if (parsedItems === null || parsedCoins === null) return null;
  return { ...(parsedItems && parsedItems.length > 0 ? { items: parsedItems } : {}), ...(parsedCoins ? { coins: parsedCoins } : {}) };
}

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;

/** Sources whose count may be above 1 */
export const isCountable = (source: ParticipantSource): boolean => source === 'srd' || source === 'creature';

/** Default side of a newly added participant */
export const defaultSide = (source: ParticipantSource): EncounterSide => (source === 'pc' || source === 'party' ? 'players' : 'enemies');

export function parseParticipant(value: unknown): PreparedParticipant | null {
  if (!isObject(value)) return null;
  const { key, source, ref, count, side, label, loot, xp, faction, arrives, announced, ...rest } = value;
  if (Object.keys(rest).length > 0) return null;
  if (typeof key !== 'string' || !KEY.test(key)) return null;
  if (!(PARTICIPANT_SOURCES as readonly unknown[]).includes(source)) return null;
  const typedSource = source as ParticipantSource;
  if (typeof ref !== 'string' || !(typedSource === 'srd' ? SLUG.test(ref) && ref.length <= 80 : UUID.test(ref))) return null;
  if (!Number.isInteger(count) || (count as number) < 1 || (count as number) > (isCountable(typedSource) ? PARTICIPANT_COUNT_MAX : 1)) return null;
  if (!(ENCOUNTER_SIDES as readonly unknown[]).includes(side)) return null;
  if (label !== undefined && !isText(label, PARTICIPANT_LABEL_MAX)) return null;
  if (faction !== undefined && !isFactionId(faction)) return null;
  // Loot and XP belong to creatures and NPCs, never to characters or parties
  const fights = typedSource !== 'pc' && typedSource !== 'party';
  const parsedLoot = loot === undefined ? undefined : fights ? parseLootLines(loot) : null;
  if (parsedLoot === null || (xp !== undefined && (!fights || !isXp(xp)))) return null;
  if (arrives !== undefined && !isArrivalRound(arrives)) return null;
  if (announced !== undefined && (announced !== true || !fights || arrives === undefined)) return null;
  return {
    key,
    source: typedSource,
    ref,
    count: count as number,
    side: side as EncounterSide,
    ...(label !== undefined ? { label: label as string } : {}),
    ...(parsedLoot ? { loot: parsedLoot } : {}),
    ...(xp !== undefined ? { xp: xp as number } : {}),
    ...(faction !== undefined ? { faction } : {}),
    ...(arrives !== undefined ? { arrives } : {}),
    ...(announced ? { announced: true as const } : {}),
  };
}

function parseParticipants(value: unknown): PreparedParticipant[] | null {
  if (!Array.isArray(value) || value.length > ENCOUNTER_PARTICIPANTS_MAX) return null;
  const parsed = value.map(parseParticipant);
  if (parsed.some((participant) => participant === null)) return null;
  const list = parsed as PreparedParticipant[];
  if (new Set(list.map((participant) => participant.key)).size !== list.length) return null;
  // A character, NPC or party takes part once
  const singles = list.filter((participant) => !isCountable(participant.source)).map((participant) => `${participant.source}:${participant.ref}`);
  if (new Set(singles).size !== singles.length) return null;
  return list;
}

function parseTags(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > ENCOUNTER_TAGS_MAX) return null;
  if (!value.every((tag) => isText(tag, ENCOUNTER_TAG_MAX))) return null;
  const tags = value as string[];
  return new Set(tags.map((tag) => tag.toLocaleLowerCase())).size === tags.length ? tags : null;
}

/** Validates a decrypted payload (older `notes` become DM notes); null when it isn't a valid encounter */
export function parseEncounterPayload(value: unknown): EncounterPayload | null {
  if (!isObject(value)) return null;
  const record = value;
  // Encounters saved before the overhaul kept their DM notes in `notes`
  if ('notes' in record && 'dmNotes' in record) return null;
  const { notes, ...current } = record;
  const { v, name, description, dmNotes = notes, location, tags, slides, participants, loot, lootMode, xp, playedAt, pursuit, hideOpponents, hideKind, factions, relations, ai, ...rest } = current;
  if (Object.keys(rest).length > 0 || v !== ENCOUNTER_PAYLOAD_VERSION) return null;
  if (!isText(name, ENCOUNTER_NAME_MAX)) return null;
  if (description !== undefined && !isText(description, ENCOUNTER_DESCRIPTION_MAX)) return null;
  if (dmNotes !== undefined && !isText(dmNotes, ENCOUNTER_NOTES_MAX)) return null;
  if (location !== undefined && (typeof location !== 'string' || !WORLD_REF.test(location))) return null;
  const parsedTags = tags === undefined ? undefined : parseTags(tags);
  if (parsedTags === null) return null;
  if (playedAt !== undefined && (typeof playedAt !== 'string' || !ISO_TIME.test(playedAt))) return null;
  const list = parseParticipants(participants);
  if (!list) return null;
  const parsedLoot = loot === undefined ? undefined : parseEncounterLoot(loot);
  if (parsedLoot === null) return null;
  const parsedSlides = slides === undefined ? undefined : parseSlides(slides);
  if (parsedSlides === null) return null;
  if (lootMode !== undefined && !(LOOT_MODES as readonly unknown[]).includes(lootMode)) return null;
  if (xp !== undefined && !isXp(xp)) return null;
  const parsedPursuit = pursuit === undefined ? undefined : parsePursuit(pursuit);
  if (parsedPursuit === null) return null;
  if (hideOpponents !== undefined && hideOpponents !== true) return null;
  if (hideKind !== undefined && (hideKind !== true || !hideOpponents)) return null;
  const parsedFactions = factions === undefined ? undefined : parsePreparedFactions(factions);
  const parsedRelations = relations === undefined ? undefined : parseRelations(relations);
  if (parsedFactions === null || parsedRelations === null) return null;
  const known = new Set(parsedFactions?.map((item) => item.id));
  if (list.some((item) => item.faction !== undefined && !known.has(item.faction)) || parsedRelations?.some((item) => !known.has(item.a) || !known.has(item.b))) return null;
  const mark = readAiMark(ai);
  if (!mark) return null;
  return {
    v: ENCOUNTER_PAYLOAD_VERSION,
    name,
    ...(description !== undefined ? { description: description as string } : {}),
    ...(dmNotes !== undefined ? { dmNotes: dmNotes as string } : {}),
    ...(location !== undefined ? { location: location as string } : {}),
    ...(parsedTags ? { tags: parsedTags } : {}),
    ...(parsedSlides ? { slides: parsedSlides } : {}),
    participants: list,
    ...(parsedLoot && Object.keys(parsedLoot).length > 0 ? { loot: parsedLoot } : {}),
    ...(lootMode !== undefined ? { lootMode: lootMode as LootMode } : {}),
    ...(xp !== undefined ? { xp: xp as number } : {}),
    ...(playedAt !== undefined ? { playedAt: playedAt as string } : {}),
    ...(parsedPursuit ? { pursuit: parsedPursuit } : {}),
    ...(hideOpponents ? { hideOpponents: true as const } : {}),
    ...(hideKind ? { hideKind: true as const } : {}),
    ...(parsedFactions ? { factions: parsedFactions } : {}),
    ...(parsedRelations ? { relations: parsedRelations } : {}),
    ...mark,
  };
}

function parsePursuit(value: unknown): PursuitSettings | null {
  if (!isObject(value)) return null;
  const { lead, strainFrom, quarry, distance, surroundings, ...rest } = value;
  const place = SURROUNDINGS.find((item) => item === surroundings);
  if ((surroundings !== undefined && !place) || (distance !== undefined && !isDistance(distance))) return null;
  if (Object.keys(rest).length > 0 || !isLead(lead) || !isStrainFrom(strainFrom) || !(PURSUIT_QUARRIES as readonly unknown[]).includes(quarry)) return null;
  return { lead, strainFrom, quarry: quarry as PursuitQuarry, ...(distance !== undefined ? { distance } : {}), ...(place ? { surroundings: place } : {}) };
}

export interface EncounterDraft {
  name: string;
  description: string;
  dmNotes: string;
  /** `world:<id>` or null */
  location: string | null;
  tags: string[];
  slides: Slide[];
  participants: PreparedParticipant[];
  loot: EncounterLoot;
  lootMode: LootMode;
  xp: number | null;
  playedAt?: string;
  /** A pursuit instead of a fight */
  pursuit: PursuitSettings | null;
  /** Opponents hidden until a DM role unveils them */
  hideOpponents: boolean;
  /** Hidden opponents show their creature type */
  hideKind: boolean;
  /** Null while the encounter has no factions of its own */
  factions?: PreparedFaction[] | null;
  relations?: RelationEntry[];
}

const clampXp = (value: number) => Math.min(XP_MAX, Math.max(0, Math.round(value)));

/** Lines of the same item and stage add up; empty lines go */
export function cleanLines(lines: readonly LootLine[]): LootLine[] {
  const merged = new Map<string, LootLine>();
  for (const line of lines) {
    const quantity = Math.round(line.quantity);
    if (quantity < 1) continue;
    const key = `${line.ref}|${line.condition ?? ''}`;
    const current = merged.get(key);
    merged.set(key, { ref: line.ref, quantity: Math.min(LOOT_QUANTITY_MAX, (current?.quantity ?? 0) + quantity), ...(line.condition ? { condition: line.condition } : {}) });
  }
  return [...merged.values()].slice(0, LOOT_LINES_MAX);
}

/** Cleans what the wizard holds into a payload; null when the name is missing or something is invalid */
export function buildEncounterPayload(input: EncounterDraft): EncounterPayload | null {
  const name = input.name.trim().slice(0, ENCOUNTER_NAME_MAX);
  const description = input.description.trim().slice(0, ENCOUNTER_DESCRIPTION_MAX);
  const dmNotes = input.dmNotes.trim().slice(0, ENCOUNTER_NOTES_MAX);
  const seen = new Set<string>();
  const tags = input.tags
    .map((tag) => tag.trim().slice(0, ENCOUNTER_TAG_MAX))
    .filter((tag) => {
      const key = tag.toLocaleLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, ENCOUNTER_TAGS_MAX);
  // A pursuit has two sides and no factions
  const own = input.factions && !input.pursuit ? aligned(input.factions, input.participants) : null;
  const factions = own?.factions.map(({ name: typed, ...faction }) => ({ ...faction, ...(typed?.trim() ? { name: typed.trim().slice(0, FACTION_NAME_MAX).trim() } : {}) }));
  const ids = new Set(factions?.map((item) => item.id));
  const relations = (input.relations ?? []).filter((item) => ids.has(item.a) && ids.has(item.b));
  const participants = (own?.members ?? input.participants).slice(0, ENCOUNTER_PARTICIPANTS_MAX).map((participant) => {
    const label = participant.label?.trim().slice(0, PARTICIPANT_LABEL_MAX);
    const count = isCountable(participant.source) ? Math.min(PARTICIPANT_COUNT_MAX, Math.max(1, Math.round(participant.count))) : 1;
    const fights = participant.source !== 'pc' && participant.source !== 'party';
    return {
      key: participant.key,
      source: participant.source,
      ref: participant.ref,
      count,
      side: participant.side,
      ...(label ? { label } : {}),
      ...(fights && participant.loot ? { loot: cleanLines(participant.loot) } : {}),
      ...(fights && participant.xp !== undefined ? { xp: clampXp(participant.xp) } : {}),
      ...(own && participant.faction ? { faction: participant.faction } : {}),
      // On the track of a pursuit it is the distance that counts, not the round
      ...(participant.arrives !== undefined && !input.pursuit ? { arrives: participant.arrives, ...(fights && participant.announced ? { announced: true as const } : {}) } : {}),
    };
  });
  const slides = input.slides.slice(0, SLIDES_MAX).map((slide) => {
    const text = slide.text?.trim().slice(0, SLIDE_TEXT_MAX);
    return { image: slide.image, ...(text ? { text } : {}) };
  });
  const lootItems = cleanLines(input.loot.items ?? []);
  const coinEntries = Object.entries(input.loot.coins ?? {}).flatMap(([id, amount]) => (Math.round(amount) >= 1 ? [[id, Math.min(COIN_MAX, Math.round(amount))] as const] : []));
  const coins = coinEntries.length > 0 ? Object.fromEntries(coinEntries) : null;
  return parseEncounterPayload({
    v: ENCOUNTER_PAYLOAD_VERSION,
    name,
    ...(description ? { description } : {}),
    ...(dmNotes ? { dmNotes } : {}),
    ...(input.location ? { location: input.location } : {}),
    ...(tags.length > 0 ? { tags } : {}),
    ...(slides.length > 0 ? { slides } : {}),
    participants,
    ...(lootItems.length > 0 || coins ? { loot: { ...(lootItems.length > 0 ? { items: lootItems } : {}), ...(coins ? { coins } : {}) } } : {}),
    // Always stored: the campaign's default applies only to encounters without a choice
    lootMode: input.lootMode,
    ...(input.xp !== null ? { xp: clampXp(input.xp) } : {}),
    ...(input.playedAt ? { playedAt: input.playedAt } : {}),
    ...(input.pursuit ? { pursuit: input.pursuit } : {}),
    // A pursuit has no combatant list to hide them in
    ...(input.hideOpponents && !input.pursuit ? { hideOpponents: true, ...(input.hideKind ? { hideKind: true } : {}) } : {}),
    ...(factions ? { factions } : {}),
    ...(relations.length > 0 ? { relations } : {}),
  });
}

/** The wizard's starting point for an existing payload */
export function draftOf(payload: EncounterPayload | null, defaultLootMode: LootMode = DEFAULT_LOOT_MODE): EncounterDraft {
  return {
    name: payload?.name ?? '',
    description: payload?.description ?? '',
    dmNotes: payload?.dmNotes ?? '',
    location: payload?.location ?? null,
    tags: payload?.tags ?? [],
    slides: payload?.slides ?? [],
    participants: payload?.participants ?? [],
    loot: payload?.loot ?? {},
    lootMode: payload?.lootMode ?? defaultLootMode,
    xp: payload?.xp ?? null,
    ...(payload?.playedAt ? { playedAt: payload.playedAt } : {}),
    pursuit: payload?.pursuit ?? null,
    hideOpponents: payload?.hideOpponents === true,
    // The kind shows by default; encounters stored hidden before the choice keep it unknown
    hideKind: payload?.hideOpponents ? payload.hideKind === true : true,
    factions: payload?.factions ?? null,
    relations: payload?.relations ?? [],
  };
}

/** Number of combatants per camp (counts of monsters; a party counts as its members when they are known) */
export function campCounts(participants: readonly PreparedParticipant[], partySize: (id: string) => number = () => 1): Record<Camp, number> {
  const counts: Record<Camp, number> = { friend: 0, foe: 0, neutral: 0 };
  for (const item of participants) counts[campOf(item.side)] += item.source === 'party' ? Math.max(1, partySize(item.ref)) : item.count;
  return counts;
}

/** A short random key for a new participant */
export function participantKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, '0')).join('').slice(0, 12);
}

/** Stored pictures that belong to the encounter alone: slides and own pictures of factions, never those of articles or parties */
export const ownImages = (payload: Pick<EncounterPayload, 'slides' | 'factions'>): string[] => [
  ...(payload.slides ?? []).map((slide) => slide.image.path),
  ...(payload.factions ?? []).flatMap((faction) => (faction.own && faction.image ? [faction.image.path] : [])),
];
