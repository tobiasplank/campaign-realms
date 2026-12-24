/**
 * Factions of an encounter (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): up to eight
 * groups with a name, a tone and a sign (picture or symbol), and how they
 * stand to each other. Every faction has one of the four sides as its base,
 * which decides loot, Experience Points and the relations nobody set. A fight
 * without factions of its own works with the sides alone.
 *
 * Types, strict parsers and relations, for prepared encounters and events
 * alike. What the wizard does with them stands in factionDraft.ts, how they
 * come into a fight in factionLaunch.ts, foldFactions.ts and factionState.ts.
 */
import { isObject } from '../validate';
import { campOf, ENCOUNTER_SIDES, type Camp, type EncounterSide } from './sides';
import { parseSlideImage, type SlideImage } from './slideImage';

export const FACTIONS_MAX = 8;
export const FACTION_NAME_MAX = 60;

/** Colours of a faction (`--realm-faction-<tone>`); never the only mark (`[A11Y-3]`) */
export const FACTION_TONES = ['moss', 'ruby', 'gold', 'river', 'plum', 'copper', 'slate', 'ivory'] as const;
export type FactionTone = (typeof FACTION_TONES)[number];

/** Symbols of a faction without a picture, by their icon names */
export const FACTION_SYMBOLS = ['shield', 'swords', 'coins', 'crown', 'skull', 'paw-print', 'trees', 'moon-star'] as const;
export type FactionSymbol = (typeof FACTION_SYMBOLS)[number];

export const FACTION_RELATIONS = ['hostile', 'neutral', 'allied'] as const;
export type FactionRelation = (typeof FACTION_RELATIONS)[number];

/** A faction as a running fight shows it */
export interface Faction {
  id: string;
  name: string;
  tone: FactionTone;
  symbol: FactionSymbol;
  /** Its base; exactly one faction stands on the players' side */
  side: EncounterSide;
  /** Shown instead of the symbol */
  image?: SlideImage;
}

/** A faction of a prepared encounter */
export interface PreparedFaction extends Omit<Faction, 'name'> {
  /** Absent: the name of its side, in each reader's language until the fight starts */
  name?: string;
  /** The DM prefers the symbol although there is a picture */
  showSymbol?: true;
  /** The picture was uploaded for this encounter and goes with it; others belong to a codex article or a party */
  own?: true;
  /** Where it comes from: `world:<id>` (an organization) or `party:<id>` (an adventuring party) */
  ref?: string;
  /** Players learn of it only when a DM role reveals it */
  hidden?: true;
}

/** How two factions stand to each other, where a DM role said so */
export interface RelationEntry {
  a: string;
  b: string;
  relation: FactionRelation;
}

const ID = /^[a-z0-9]{1,16}$/;
const REF = /^(?:world|party):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);
const isName = (value: unknown): value is string => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= FACTION_NAME_MAX;
const isMark = (value: unknown) => value === undefined || value === true;

export const isFactionId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);
export const isRelation = (value: unknown): value is FactionRelation => oneOf(FACTION_RELATIONS, value);

/** Strict parser of a prepared faction; null when malformed */
function parsePreparedFaction(value: unknown): PreparedFaction | null {
  if (!isObject(value)) return null;
  const { id, name, tone, symbol, side, image, showSymbol, own, ref, hidden, ...rest } = value;
  if (Object.keys(rest).length > 0 || !isFactionId(id) || !oneOf(FACTION_TONES, tone) || !oneOf(FACTION_SYMBOLS, symbol) || !oneOf(ENCOUNTER_SIDES, side)) return null;
  if ((name !== undefined && !isName(name)) || (ref !== undefined && (typeof ref !== 'string' || !REF.test(ref)))) return null;
  if (!isMark(showSymbol) || !isMark(own) || !isMark(hidden)) return null;
  // The players know themselves
  if (hidden && side === 'players') return null;
  const picture = image === undefined ? undefined : parseSlideImage(image);
  if (picture === null || (!picture && (showSymbol || own))) return null;
  return {
    id,
    ...(name !== undefined ? { name } : {}),
    tone,
    symbol,
    side,
    ...(picture ? { image: picture } : {}),
    ...(showSymbol ? { showSymbol: true as const } : {}),
    ...(own ? { own: true as const } : {}),
    ...(ref !== undefined ? { ref } : {}),
    ...(hidden ? { hidden: true as const } : {}),
  };
}

/** Strict parser of a list whose entries `parse` reads; ids appear once and at most one faction is the players' */
function parseList<T extends { id: string; side: EncounterSide }>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > FACTIONS_MAX) return null;
  const list = value.flatMap((item) => parse(item) ?? []);
  if (list.length !== value.length || new Set(list.map((item) => item.id)).size !== list.length) return null;
  return list.filter((item) => item.side === 'players').length <= 1 ? list : null;
}

/** Factions of a prepared encounter: one of them is the players' */
export function parsePreparedFactions(value: unknown): PreparedFaction[] | null {
  const list = parseList(value, parsePreparedFaction);
  return list?.some((item) => item.side === 'players') ? list : null;
}

/** Factions of an event: named, and nothing in them that only DM roles may know */
export const parseFactions = (value: unknown): Faction[] | null =>
  parseList(value, (item) => {
    const faction = parsePreparedFaction(item);
    if (!faction || faction.name === undefined || faction.showSymbol || faction.own || faction.ref || faction.hidden) return null;
    return { ...faction, name: faction.name };
  });

const pairOf = (a: string, b: string): string => (a < b ? `${a} ${b}` : `${b} ${a}`);

/** Relations between factions; each pair appears once */
export function parseRelations(value: unknown): RelationEntry[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > (FACTIONS_MAX * (FACTIONS_MAX - 1)) / 2) return null;
  const list = value.flatMap((item): RelationEntry[] => {
    if (!isObject(item)) return [];
    const { a, b, relation, ...rest } = item;
    return Object.keys(rest).length === 0 && isFactionId(a) && isFactionId(b) && a !== b && isRelation(relation) ? [{ a, b, relation }] : [];
  });
  return list.length === value.length && new Set(list.map((item) => pairOf(item.a, item.b))).size === list.length ? list : null;
}

/** The list with this relation instead of the pair's earlier one */
export const withRelation = (relations: readonly RelationEntry[], entry: RelationEntry): RelationEntry[] => [...relations.filter((item) => pairOf(item.a, item.b) !== pairOf(entry.a, entry.b)), entry];

/** How two camps stand to each other: the default of factions nobody related, and of fights without factions */
export const campRelation = (a: Camp, b: Camp): FactionRelation => (a === 'neutral' || b === 'neutral' ? 'neutral' : a === b ? 'allied' : 'hostile');

/** How two factions stand to each other: what a DM role set, otherwise what follows from their sides */
export function relationOf(relations: readonly RelationEntry[], a: Pick<Faction, 'id' | 'side'>, b: Pick<Faction, 'id' | 'side'>): FactionRelation {
  if (a.id === b.id) return 'allied';
  const pair = pairOf(a.id, b.id);
  return relations.find((item) => pairOf(item.a, item.b) === pair)?.relation ?? campRelation(campOf(a.side), campOf(b.side));
}

/** The camp of whoever stands like this to the players */
export const campFor = (relation: FactionRelation): Camp => (relation === 'allied' ? 'friend' : relation === 'hostile' ? 'foe' : 'neutral');
