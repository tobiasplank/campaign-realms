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
 */
import { parseLocalizedText, type LocalizedText } from '../srd/content';
import { validateContentData, type MonsterData, type MonsterEntry } from '../srd/schema';
import { creatureAttack, parseCompanionPlay, restCompanion, type CompanionPlay, type CreatureAttack } from '../play/companions';

export const NPC_STATBLOCK_VERSION = 1;
export const STATBLOCK_SOURCES = ['new', 'srd', 'creature', 'commoner', 'npc'] as const;
export type StatBlockSource = (typeof STATBLOCK_SOURCES)[number];

/** Highest legendary counter accepted (the SRD peaks at 6) */
export const LEGENDARY_LIMIT = 20;

export interface NpcStatBlockSheet {
  version: typeof NPC_STATBLOCK_VERSION;
  kind: 'statblock';
  /** Name of the stat block ("Bandit Captain"), shown under the NPC's name */
  name: LocalizedText;
  statBlock: MonsterData;
  /** Where the stat block was copied from */
  source: StatBlockSource;
}

export interface NpcStatBlockPlay extends CompanionPlay {
  version: typeof NPC_STATBLOCK_VERSION;
  kind: 'statblock';
  /** Legendary Action uses spent this round; absent when none */
  legendaryActions?: number;
  /** Legendary Resistance uses spent today; absent when none */
  legendaryResistances?: number;
  /** The creature fights in its lair (higher legendary limits); absent otherwise */
  inLair?: true;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;

export function npcStatBlockSheet(name: LocalizedText, statBlock: MonsterData, source: StatBlockSource): NpcStatBlockSheet {
  return { version: NPC_STATBLOCK_VERSION, kind: 'statblock', name, statBlock, source };
}

/** Strict parser of the sealed stat block; the stat block passes the content schema */
export function parseNpcStatBlockSheet(value: unknown): NpcStatBlockSheet | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 5 || !['version', 'kind', 'name', 'statBlock', 'source'].every((key) => Object.hasOwn(value, key))) return null;
  if (value.version !== NPC_STATBLOCK_VERSION || value.kind !== 'statblock') return null;
  if (!(STATBLOCK_SOURCES as readonly unknown[]).includes(value.source)) return null;
  const name = parseLocalizedText(value.name as never);
  if (!name) return null;
  if (validateContentData('monster', value.statBlock, []).length > 0) return null;
  return npcStatBlockSheet(name, value.statBlock as MonsterData, value.source as StatBlockSource);
}

export const emptyStatBlockPlay = (): NpcStatBlockPlay => ({ version: NPC_STATBLOCK_VERSION, kind: 'statblock', damage: 0, tempHp: 0, tempMax: 0 });

/** Strict parser of the stat block play state */
export function parseNpcStatBlockPlay(value: unknown): NpcStatBlockPlay | null {
  if (!isObject(value) || value.version !== NPC_STATBLOCK_VERSION || value.kind !== 'statblock') return null;
  const { version: _version, kind: _kind, legendaryActions, legendaryResistances, inLair, ...rest } = value;
  const companion = parseCompanionPlay(rest);
  if (!companion) return null;
  if (legendaryActions !== undefined && !isCount(legendaryActions, LEGENDARY_LIMIT)) return null;
  if (legendaryResistances !== undefined && !isCount(legendaryResistances, LEGENDARY_LIMIT)) return null;
  if (inLair !== undefined && inLair !== true) return null;
  return compact({ ...emptyStatBlockPlay(), ...companion, legendaryActions, legendaryResistances, inLair } as NpcStatBlockPlay);
}

/** Drops counters at 0 and undefined fields, so the stored JSON stays minimal */
function compact(play: NpcStatBlockPlay): NpcStatBlockPlay {
  const result: Record<string, unknown> = { ...play };
  for (const [key, value] of Object.entries(result)) if (value === undefined || value === 0 && (key === 'legendaryActions' || key === 'legendaryResistances')) delete result[key];
  return result as unknown as NpcStatBlockPlay;
}

/** Applies a companion operation (damage, healing, conditions, notes) to the play state */
export function withCompanion(play: NpcStatBlockPlay, change: (companion: CompanionPlay) => CompanionPlay): NpcStatBlockPlay {
  const { version: _version, kind: _kind, legendaryActions, legendaryResistances, inLair, ...companion } = play;
  const next = change(companion);
  return compact({ ...emptyStatBlockPlay(), conditions: undefined, notes: undefined, ...next, legendaryActions, legendaryResistances, inLair });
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

/** Long rest: hit points back, temporary hit points end, legendary uses return */
export const restStatBlock = (play: NpcStatBlockPlay): NpcStatBlockPlay =>
  compact({ ...withCompanion(play, restCompanion), legendaryActions: 0, legendaryResistances: 0 });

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
