/**
 * NPCs that fight with a stat block (plan 20261211_plan_phaseP2e_npcs,
 * phase P2f). The stat block is sealed into the NPC's `sheet` section and
 * its play state into `state`, each marked with `kind: 'statblock'`, so it
 * is never mistaken for a sheet with class levels or a character's play
 * state. Switching between the two kinds replaces both sections.
 *
 * The play state follows the companion rules (hit points, temporary hit
 * points, conditions, notes) and adds the legendary counters: Legendary
 * Action uses (regained at the start of the creature's turn) and Legendary
 * Resistance (per day). Their limits are read from the stat block text.
 *
 * The creature an NPC was made from (`base`) and what it wears and carries
 * belong to plan 20261229_plan_npc_like_characters.md, section 8.
 */
import { parseLocalizedText, type LocalizedText } from '../srd/content';
import { MONSTER_SECTIONS, parseContentData, type MonsterData, type MonsterEntry, type MonsterSection } from '../srd/schema';
import { parseBookedFights, parseCarriedPlay, parseEncounterMarker, type BookedFight, type CarriedPlay } from '../play/state';
import { creatureAttack, creatureMaxHp, parseCompanionPlay, restCompanion, type CompanionPlay, type CreatureAttack } from '../play/companions';
import { hasOnly, isObject } from '../validate';

export const NPC_STATBLOCK_VERSION = 1;
export const STATBLOCK_SOURCES = ['new', 'srd', 'creature', 'commoner', 'npc'] as const;
export type StatBlockSource = (typeof STATBLOCK_SOURCES)[number];

/** Highest legendary counter accepted (the SRD peaks at 6) */
export const LEGENDARY_LIMIT = 20;

/** The creature a stat block was copied from. Holds no name: whoever leads the NPC reads this, too */
export interface StatBlockBase {
  /** `srd:<slug>`, `campaign:<content id>`, or `commoner` for a commoner of the campaign */
  ref: string;
  /** Keyed fingerprint of the values taken over, to notice that the creature changed since; absent where nobody compares, as for hidden creatures */
  print?: string;
}

const BASE_REF = /^(?:srd:[a-z0-9]+(?:-[a-z0-9]+)*|campaign:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|commoner)$/;
const BASE_REF_MAX = 120;
/** 32 bytes as hex digits */
const BASE_PRINT = /^[0-9a-f]{64}$/;

export function parseStatBlockBase(value: unknown): StatBlockBase | null {
  if (!isObject(value) || !hasOnly(value, ['ref', 'print'])) return null;
  const { ref, print } = value;
  if (typeof ref !== 'string' || ref.length > BASE_REF_MAX || !BASE_REF.test(ref)) return null;
  if (print !== undefined && (typeof print !== 'string' || !BASE_PRINT.test(print))) return null;
  return { ref, ...(print !== undefined ? { print } : {}) };
}

export interface NpcStatBlockSheet {
  version: typeof NPC_STATBLOCK_VERSION;
  kind: 'statblock';
  /** Name of the stat block ("Bandit Captain"), shown under the NPC's name */
  name: LocalizedText;
  statBlock: MonsterData;
  /** Where the stat block was copied from */
  source: StatBlockSource;
  /** The very creature it was copied from; absent on older sheets and for values made from nothing */
  base?: StatBlockBase;
}

export interface NpcStatBlockPlay extends CompanionPlay, CarriedPlay {
  version: typeof NPC_STATBLOCK_VERSION;
  kind: 'statblock';
  /** Legendary Action uses spent this round; absent when none */
  legendaryActions?: number;
  /** Legendary Resistance uses spent today; absent when none */
  legendaryResistances?: number;
  /** The creature fights in its lair (higher legendary limits); absent otherwise */
  inLair?: true;
  /** Spent uses of limited entries (Recharge, X/Day) by `limitedEntries` key, and of items by `item:<item reference>`; absent when none */
  used?: Record<string, number>;
  /** The last event of a running encounter booked into this state, so each change counts once */
  encounter?: { id: string; seq: number };
  /** The last booked event of the other open fights (paused ones); absent when none */
  fights?: BookedFight[];
}

/** Most limited entries tracked, and the longest key */
export const USED_LIMITS = { entries: 64, key: 160, item: 100 } as const;

const isCount = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;

export function npcStatBlockSheet(name: LocalizedText, statBlock: MonsterData, source: StatBlockSource, base?: StatBlockBase): NpcStatBlockSheet {
  return { version: NPC_STATBLOCK_VERSION, kind: 'statblock', name, statBlock, source, ...(base ? { base } : {}) };
}

/** Strict parser of the sealed stat block; the stat block passes the content schema */
export function parseNpcStatBlockSheet(value: unknown): NpcStatBlockSheet | null {
  if (!isObject(value)) return null;
  const required = ['version', 'kind', 'name', 'statBlock', 'source'];
  if (!hasOnly(value, [...required, 'base']) || !required.every((key) => Object.hasOwn(value, key))) return null;
  if (value.version !== NPC_STATBLOCK_VERSION || value.kind !== 'statblock') return null;
  const source = STATBLOCK_SOURCES.find((entry) => entry === value.source);
  const name = parseLocalizedText(value.name);
  const statBlock = parseContentData('monster', value.statBlock);
  if (!source || !name || !statBlock) return null;
  const base = value.base === undefined ? undefined : parseStatBlockBase(value.base);
  if (base === null) return null;
  return npcStatBlockSheet(name, statBlock, source, base);
}

/** No more spent than the stat block has, also after two members spent the last use at the same moment */
export function normalizeStatBlockPlay(play: NpcStatBlockPlay, data: MonsterData): NpcStatBlockPlay {
  const { actions, resistances } = legendaryLimits(data);
  const most = (limit: LegendaryLimit | null) => Math.max(limit?.uses ?? 0, limit?.lair ?? 0);
  const next: NpcStatBlockPlay = { ...play, damage: Math.min(play.damage, creatureMaxHp(data)) };
  if (play.legendaryActions && actions) next.legendaryActions = Math.min(play.legendaryActions, most(actions));
  if (play.legendaryResistances && resistances) next.legendaryResistances = Math.min(play.legendaryResistances, most(resistances));
  if (play.used) {
    const uses = new Map(limitedEntries(data).map((entry) => [entry.key, usesOf(entry.limit)]));
    next.used = Object.fromEntries(Object.entries(play.used).map(([key, spent]) => [key, Math.min(spent, uses.get(key) ?? spent)]));
  }
  return compact(next);
}

export const emptyStatBlockPlay = (): NpcStatBlockPlay => ({ version: NPC_STATBLOCK_VERSION, kind: 'statblock', damage: 0, tempHp: 0, tempMax: 0 });

/** Strict parser of the stat block play state */
export function parseNpcStatBlockPlay(value: unknown): NpcStatBlockPlay | null {
  if (!isObject(value) || value.version !== NPC_STATBLOCK_VERSION || value.kind !== 'statblock') return null;
  const { version: _version, kind: _kind, legendaryActions, legendaryResistances, inLair, used, encounter, fights, attuned, wear, repairs, equipped, packs, liquids, stowedFuel, doses, ...rest } = value;
  const companion = parseCompanionPlay(rest);
  const carried = parseCarriedPlay({ attuned, wear, repairs, equipped, packs, liquids, stowedFuel, doses });
  if (!companion || !carried) return null;
  if (used !== undefined) {
    if (!isObject(used)) return null;
    const entries = Object.entries(used);
    if (entries.length === 0 || entries.length > USED_LIMITS.entries) return null;
    if (!entries.every(([key, count]) => key.length > 0 && key.length <= USED_LIMITS.key && isCount(count, key.startsWith('item:') ? USED_LIMITS.item : LEGENDARY_LIMIT))) return null;
  }
  if (legendaryActions !== undefined && !isCount(legendaryActions, LEGENDARY_LIMIT)) return null;
  if (legendaryResistances !== undefined && !isCount(legendaryResistances, LEGENDARY_LIMIT)) return null;
  if (inLair !== undefined && inLair !== true) return null;
  const marker = encounter === undefined ? undefined : parseEncounterMarker(encounter);
  if (marker === null) return null;
  const others = fights === undefined ? undefined : parseBookedFights(fights);
  if (others === null) return null;
  return compact({ ...emptyStatBlockPlay(), ...companion, ...carried, legendaryActions, legendaryResistances, inLair, used: used as Record<string, number> | undefined, encounter: marker, fights: others } as NpcStatBlockPlay);
}

/** Drops counters at 0 and undefined fields, so the stored JSON stays minimal */
function compact(play: NpcStatBlockPlay): NpcStatBlockPlay {
  const result: Record<string, unknown> = { ...play };
  for (const [key, value] of Object.entries(result)) {
    if (value === undefined || (value === 0 && (key === 'legendaryActions' || key === 'legendaryResistances'))) delete result[key];
  }
  if (play.used) {
    const used = Object.fromEntries(Object.entries(play.used).filter(([, count]) => count > 0));
    if (Object.keys(used).length > 0) result.used = used;
    else delete result.used;
  }
  return result as unknown as NpcStatBlockPlay;
}

/** Applies a companion operation (damage, healing, conditions, notes) to the play state */
export function withCompanion(play: NpcStatBlockPlay, change: (companion: CompanionPlay) => CompanionPlay): NpcStatBlockPlay {
  const { version: _version, kind: _kind, legendaryActions, legendaryResistances, inLair, used, ...companion } = play;
  const next = change(companion);
  return compact({ ...emptyStatBlockPlay(), conditions: undefined, notes: undefined, ...next, legendaryActions, legendaryResistances, inLair, used });
}

// ---------------------------------------------------------------------------
// Legendary counters
// ---------------------------------------------------------------------------

export interface LegendaryLimit {
  uses: number;
  /** Uses in the creature's lair, when the stat block names them */
  lair: number | null;
}

export interface LegendaryLimits {
  actions: LegendaryLimit | null;
  resistances: LegendaryLimit | null;
}

const NUMBERS = /\d+/g;

/** The first two numbers of a text, as base and lair value ("3 (4 in Lair)", "3/Day, or 4/Day in Lair") */
function limitOf(text: string): LegendaryLimit | null {
  const numbers = (text.match(NUMBERS) ?? []).map(Number).filter((number) => number >= 1 && number <= LEGENDARY_LIMIT);
  if (numbers.length === 0) return null;
  const lair = numbers.length > 1 && /lair|hort/i.test(text) ? numbers[1] : null;
  return { uses: numbers[0], lair };
}

const texts = (text: LocalizedText | undefined): string[] => (text ? [text.en, ...Object.values(text)].filter((entry): entry is string => Boolean(entry)) : []);

const isLegendaryResistance = (entry: MonsterEntry) => texts(entry.name).some((name) => /legendary resistance|legendäre resistenz/i.test(name));

/**
 * Legendary limits of a stat block. Legendary Action uses come from the
 * intro of the legendary action section ("Legendary Action Uses: 3 (4 in
 * Lair)"; 3 when the intro names none), Legendary Resistance from the
 * trait's name ("Legendary Resistance (3/Day, or 4/Day in Lair)").
 */
export function legendaryLimits(data: MonsterData): LegendaryLimits {
  const section = data.sections.legendaryActions;
  let actions: LegendaryLimit | null = null;
  if (section && section.entries.length > 0) {
    const intro = texts(section.intro).map((text) => text.slice(0, text.search(/[.;]\s|$/))).find((text) => limitOf(text));
    actions = (intro && limitOf(intro)) || { uses: 3, lair: null };
  }
  const trait = (data.sections.traits?.entries ?? []).find(isLegendaryResistance);
  const resistances = trait ? texts(trait.name).map(limitOf).find(Boolean) ?? null : null;
  return { actions, resistances };
}

export const limitIn = (limit: LegendaryLimit | null, inLair: boolean): number => (limit ? (inLair && limit.lair ? limit.lair : limit.uses) : 0);

export function spendLegendary(play: NpcStatBlockPlay, counter: 'legendaryActions' | 'legendaryResistances', limit: number, delta: number): NpcStatBlockPlay {
  const value = Math.min(limit, Math.max(0, (play[counter] ?? 0) + delta));
  return compact({ ...play, [counter]: value });
}

/** Start of the creature's turn: every Legendary Action use returns */
export const startTurn = (play: NpcStatBlockPlay): NpcStatBlockPlay => compact({ ...play, legendaryActions: 0 });

export const setInLair = (play: NpcStatBlockPlay, inLair: boolean): NpcStatBlockPlay => compact({ ...play, inLair: inLair ? true : undefined });

/** Long rest: hit points back, temporary hit points end, legendary and limited uses return */
export const restStatBlock = (play: NpcStatBlockPlay): NpcStatBlockPlay =>
  compact({ ...withCompanion(play, restCompanion), legendaryActions: 0, legendaryResistances: 0, used: undefined });

// ---------------------------------------------------------------------------
// Limited entries: Recharge and X/Day
// ---------------------------------------------------------------------------

export type UseLimit =
  /** Regained when a d6 at the start of the creature's turn shows `min` or higher */
  | { kind: 'recharge'; min: number }
  /** Regained after a short or long rest */
  | { kind: 'rest' }
  | { kind: 'day'; uses: number };

export interface LimitedEntry {
  key: string;
  section: MonsterSection;
  entry: MonsterEntry;
  limit: UseLimit;
}

/** The use limit printed in an entry's name: "(Recharge 5–6)", "(Aufladung 6)", "(2/Day)", "(1-mal täglich)" */
export function entryLimit(entry: MonsterEntry): UseLimit | null {
  if (isLegendaryResistance(entry)) return null;
  for (const name of texts(entry.name)) {
    const recharge = /\((?:Recharge|Aufladung)\s+(\d)(?:\s*[–-]\s*6)?\)/i.exec(name);
    if (recharge) {
      const min = Number(recharge[1]);
      if (min >= 2 && min <= 6) return { kind: 'recharge', min };
    }
    if (/\((?:Recharge after|Aufladung nach)[^)]*\)/i.test(name)) return { kind: 'rest' };
    const day = /\((\d{1,2})(?:\/Day|-mal täglich)/i.exec(name);
    if (day) {
      const uses = Number(day[1]);
      if (uses >= 1 && uses <= LEGENDARY_LIMIT) return { kind: 'day', uses };
    }
  }
  return null;
}

export const usesOf = (limit: UseLimit): number => (limit.kind === 'day' ? limit.uses : 1);

/** Entries of a stat block with a use limit, keyed by section and name */
export function limitedEntries(data: MonsterData): LimitedEntry[] {
  const result: LimitedEntry[] = [];
  const seen = new Set<string>();
  for (const section of MONSTER_SECTIONS) {
    for (const entry of data.sections[section]?.entries ?? []) {
      const limit = entryLimit(entry);
      if (!limit) continue;
      const key = `${section}:${(texts(entry.name)[0] ?? '').trim().toLowerCase()}`.slice(0, USED_LIMITS.key);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ key, section, entry, limit });
    }
  }
  return result;
}

export function setUsed(play: NpcStatBlockPlay, key: string, count: number, limit: UseLimit): NpcStatBlockPlay {
  const value = Math.min(usesOf(limit), Math.max(0, Math.trunc(count)));
  return compact({ ...play, used: { ...play.used, [key]: value } });
}

// ---------------------------------------------------------------------------
// Attacks
// ---------------------------------------------------------------------------

/** The attack of a stat block action in English, or else in any language the parser reads */
export function entryAttack(entry: MonsterEntry): CreatureAttack | null {
  for (const text of texts(entry.text)) {
    const attack = creatureAttack(text);
    if (attack) return attack;
  }
  return null;
}
