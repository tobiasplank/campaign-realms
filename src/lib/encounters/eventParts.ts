/**
 * Strict parsers of what encounter events are made of (split from events.ts,
 * fix plan documentation/20261223_audit_2a_fixplan.md, S9): combatants with
 * their pictures, initiative, stat blocks, planned loot and rolled dice. The
 * events themselves are parsed in eventParse.ts.
 */
import { isChase, type ChaseValues } from './pursuit';
import { ENCOUNTER_SIDES, LOOT_MODES, parseCoins, parseLootLines, XP_MAX, type EncounterSide, type LootMode } from './prepared';
import { TOGGLE_CONDITIONS, type ToggleCondition } from '../play/conditions';
import { ABILITIES, CREATURE_TYPES, WEAPON_MASTERIES, type Ability, type CreatureType } from '../srd/schema';
import { isObject } from '../validate';
import { parseImageCrop } from '../images/crop';
import { isSrdImagePath } from '../srd/overrides';
import { parsePortraitRef } from '../rules/srd521/portrait';
import { parseDamage } from './eventRules';
import {
  ACTION_TARGETS_MAX,
  ATTACK_NAME_MAX,
  ATTACK_OPTIONS_MAX,
  COMBATANT_KINDS,
  COMBATANT_NAME_MAX,
  MULTIATTACK_MAX,
  RANGE_MAX,
  REACH_MAX,
  RESOURCE_RESETS,
  RESOURCES_MAX,
  REWARD_GROUPS_MAX,
  REWARD_LINES_MAX,
  ROLL_MODES,
  ROUND_MAX,
  type AttackOption,
  type CombatantImage,
  type CombatantKind,
  type ExtraCost,
  type InitEntry,
  type JoinedCombatant,
  type ResourceEntry,
  type ResourceReset,
  type RewardGroup,
  type RewardPlan,
  type RolledDice,
  type StatsEntry,
} from './eventTypes';

/** Ids of the creature type pictures */
const TYPE_ART = /^monster-[a-z]{2,20}$/;

export const RESOURCE_KEY_MAX = 160;
const RESOURCE_USES_MAX = 20;

const PID = /^[a-z0-9]{1,16}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type Unknown = Record<string, unknown>;
export const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
export const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;
export const isPid = (value: unknown): value is string => typeof value === 'string' && PID.test(value);
export const isCondition = (value: unknown): value is ToggleCondition => (TOGGLE_CONDITIONS as readonly unknown[]).includes(value);
export const only = (record: Unknown, keys: readonly string[]): boolean => Object.keys(record).every((key) => keys.includes(key));
export const parseDeathSaves = (value: unknown): { successes: number; failures: number } | null =>
  isObject(value) && only(value, ['successes', 'failures']) && isInt(value.successes, 0, 3) && isInt(value.failures, 0, 3) ? { successes: value.successes, failures: value.failures } : null;
export const isExtraCost = (value: unknown): value is ExtraCost => value === 'bonus' || value === 'reaction';

/** Strict parser of a combatant's picture; null when malformed */
export function parseCombatantImage(value: unknown): CombatantImage | null {
  if (!isObject(value)) return null;
  if ('srd' in value) {
    if (!only(value, ['srd', 'crop']) || !isSrdImagePath(value.srd)) return null;
    const crop = value.crop === undefined ? null : parseImageCrop(value.crop);
    if (value.crop !== undefined && !crop) return null;
    return { srd: value.srd, ...(crop ? { crop } : {}) };
  }
  if ('art' in value) return only(value, ['art']) && typeof value.art === 'string' && TYPE_ART.test(value.art) ? { art: value.art } : null;
  if (!only(value, ['portrait'])) return null;
  const portrait = parsePortraitRef(value.portrait);
  return portrait ? { portrait } : null;
}

export function parseCombatant(value: unknown): JoinedCombatant | null {
  if (!isObject(value) || !only(value, ['pid', 'name', 'side', 'kind', 'characterId', 'surprised', 'image', 'hidden', 'creatureType', 'arrives', 'init'])) return null;
  const { pid, name, side, kind, characterId, surprised, hidden, creatureType, arrives } = value;
  const init = isObject(value.init) && value.init.pid === undefined && arrives !== undefined ? parseInitEntry({ ...value.init, pid }) : null;
  if (value.init !== undefined && !init) return null;
  if (arrives !== undefined && !isInt(arrives, 1, ROUND_MAX)) return null;
  if (hidden !== undefined && (hidden !== true || kind === 'pc' || name !== '')) return null;
  // Only hidden opponents carry a creature type, and then at most its own fog picture
  if (creatureType !== undefined && (!hidden || !(CREATURE_TYPES as readonly unknown[]).includes(creatureType))) return null;
  if (hidden && value.image !== undefined && (!isObject(value.image) || value.image.art !== `monster-${String(creatureType)}`)) return null;
  if (!isPid(pid) || (!hidden && !isText(name, COMBATANT_NAME_MAX))) return null;
  if (!(ENCOUNTER_SIDES as readonly unknown[]).includes(side) || !(COMBATANT_KINDS as readonly unknown[]).includes(kind)) return null;
  if (characterId !== undefined && (kind !== 'pc' || typeof characterId !== 'string' || !UUID.test(characterId))) return null;
  if (surprised !== undefined && surprised !== true) return null;
  // Player characters carry no picture: their card's portrait shows
  const image = value.image === undefined ? null : kind === 'pc' ? null : parseCombatantImage(value.image);
  if (value.image !== undefined && !image) return null;
  return {
    pid,
    name: name as string,
    side: side as EncounterSide,
    kind: kind as CombatantKind,
    ...(characterId !== undefined ? { characterId: characterId as string } : {}),
    ...(surprised ? { surprised: true } : {}),
    ...(image ? { image } : {}),
    ...(hidden ? { hidden: true as const } : {}),
    ...(creatureType !== undefined ? { creatureType: creatureType as CreatureType } : {}),
    ...(arrives !== undefined ? { arrives: arrives as number } : {}),
    ...(init ? { init: { value: init.value, dice: init.dice, mod: init.mod } } : {}),
  };
}

/** The value is one of the dice plus the modifier (values set by hand are shaped the same way) */
export function parseInitEntry(value: unknown): InitEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'value', 'dice', 'mod'])) return null;
  const { pid, dice, mod } = value;
  if (!isPid(pid) || !isInt(mod, -10, 40) || !isInt(value.value, -9, 60)) return null;
  if (!Array.isArray(dice) || dice.length < 1 || dice.length > 2 || !dice.every((die) => isInt(die, 1, 20))) return null;
  if (!dice.some((die) => die + mod === value.value)) return null;
  return { pid, value: value.value as number, dice: dice as number[], mod };
}

/** Normal and long range, the long one at least as far */
function parseRange(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [normal, long]: unknown[] = value;
  return isInt(normal, 5, RANGE_MAX) && isInt(long, normal, RANGE_MAX) ? [normal, long] : null;
}

export function parseAttackOption(value: unknown): AttackOption | null {
  if (!isObject(value) || !only(value, ['name', 'toHit', 'damage', 'save', 'condition', 'effect', 'heal', 'concentration', 'ranged', 'reach', 'range', 'cost', 'mastery']) || !isText(value.name, ATTACK_NAME_MAX) || !isInt(value.toHit, -10, 30)) return null;
  if (value.damage !== null && (typeof value.damage !== 'string' || !parseDamage(value.damage))) return null;
  let save: AttackOption['save'];
  if (value.save !== undefined) {
    const raw = value.save;
    if (!isObject(raw) || !only(raw, ['ability', 'dc', 'half']) || !isAbility(raw.ability) || !isInt(raw.dc, 1, 40) || typeof raw.half !== 'boolean') return null;
    save = { ability: raw.ability, dc: raw.dc, half: raw.half };
  }
  if (value.condition !== undefined && !isCondition(value.condition)) return null;
  if (value.effect !== undefined && (value.effect !== true || save)) return null;
  if (value.heal !== undefined && (value.effect !== true || typeof value.heal !== 'string' || !parseDamage(value.heal))) return null;
  if (value.concentration !== undefined && value.concentration !== true) return null;
  if (value.ranged !== undefined && (value.ranged !== true || save || value.effect !== undefined)) return null;
  if (value.reach !== undefined && !isInt(value.reach, 0, REACH_MAX)) return null;
  const range = value.range === undefined ? undefined : parseRange(value.range);
  if (range === null) return null;
  if (value.cost !== undefined && !isExtraCost(value.cost)) return null;
  const mastery = WEAPON_MASTERIES.find((item) => item === value.mastery);
  if (value.mastery !== undefined && (!mastery || save || value.effect !== undefined)) return null;
  return {
    name: value.name,
    toHit: value.toHit,
    damage: value.damage as string | null,
    ...(save ? { save } : {}),
    ...(value.condition !== undefined ? { condition: value.condition as ToggleCondition } : {}),
    ...(value.effect ? { effect: true as const } : {}),
    ...(value.heal !== undefined ? { heal: value.heal as string } : {}),
    ...(value.concentration ? { concentration: true as const } : {}),
    ...(value.ranged ? { ranged: true as const } : {}),
    ...(value.reach !== undefined ? { reach: value.reach as number } : {}),
    ...(range ? { range } : {}),
    ...(isExtraCost(value.cost) ? { cost: value.cost } : {}),
    ...(mastery ? { mastery } : {}),
  };
}

export const isAbility = (value: unknown): value is Ability => (ABILITIES as readonly unknown[]).includes(value);

function parseResourceEntry(value: unknown): ResourceEntry | null {
  if (!isObject(value) || !only(value, ['key', 'name', 'max', 'reset', 'min', 'spent']) || !isText(value.key, RESOURCE_KEY_MAX)) return null;
  if (!isInt(value.max, 1, RESOURCE_USES_MAX) || !(RESOURCE_RESETS as readonly unknown[]).includes(value.reset)) return null;
  if (value.name !== undefined && !isText(value.name, ATTACK_NAME_MAX)) return null;
  if (value.reset === 'recharge' ? !isInt(value.min, 2, 6) : value.min !== undefined) return null;
  if (value.spent !== undefined && !isInt(value.spent, 1, value.max as number)) return null;
  return {
    key: value.key,
    ...(value.name !== undefined ? { name: value.name as string } : {}),
    max: value.max as number,
    reset: value.reset as ResourceReset,
    ...(value.min !== undefined ? { min: value.min as number } : {}),
    ...(value.spent !== undefined ? { spent: value.spent as number } : {}),
  };
}

export function parseStatsEntry(value: unknown): StatsEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'ac', 'hpMax', 'initMod', 'attacks', 'conSave', 'saves', 'multi', 'hp', 'temp', 'npcId', 'resources', 'source', 'chase', 'name', 'image']) || !isPid(value.pid) || !isInt(value.initMod, -10, 30)) return null;
  if (value.name !== undefined && !isText(value.name, COMBATANT_NAME_MAX)) return null;
  const image = value.image === undefined ? null : parseCombatantImage(value.image);
  if (value.image !== undefined && !image) return null;
  if (value.saves !== undefined && (!isObject(value.saves) || !Object.entries(value.saves).every(([key, bonus]) => isAbility(key) && isInt(bonus, -10, 30)))) return null;
  if (value.multi !== undefined && (!Array.isArray(value.multi) || value.multi.length === 0 || value.multi.length > MULTIATTACK_MAX || !value.multi.every((name) => isText(name, ATTACK_NAME_MAX)))) return null;
  if (value.source !== undefined && (typeof value.source !== 'string' || !STATS_SOURCE.test(value.source))) return null;
  if (value.conSave !== undefined && !isInt(value.conSave, -10, 30)) return null;
  if (value.chase !== undefined && !isChase(value.chase)) return null;
  if (value.ac !== null && !isInt(value.ac, 0, 50)) return null;
  if (value.hpMax !== null && !isInt(value.hpMax, 1, 10_000)) return null;
  if (value.hp !== undefined && (value.hpMax === null || !isInt(value.hp, 0, (value.hpMax as number) - 1))) return null;
  if (value.temp !== undefined && !isInt(value.temp, 1, 10_000)) return null;
  if (value.npcId !== undefined && (typeof value.npcId !== 'string' || !UUID.test(value.npcId))) return null;
  let resources: ResourceEntry[] | undefined;
  if (value.resources !== undefined) {
    if (!Array.isArray(value.resources) || value.resources.length === 0 || value.resources.length > RESOURCES_MAX) return null;
    const parsed = value.resources.map(parseResourceEntry);
    if (parsed.some((item) => item === null) || new Set(parsed.map((item) => item?.key)).size !== parsed.length) return null;
    resources = parsed as ResourceEntry[];
  }
  let attacks: AttackOption[] | undefined;
  if (value.attacks !== undefined) {
    if (!Array.isArray(value.attacks) || value.attacks.length === 0 || value.attacks.length > ATTACK_OPTIONS_MAX) return null;
    const parsed = value.attacks.map(parseAttackOption);
    if (parsed.some((item) => item === null)) return null;
    attacks = parsed as AttackOption[];
  }
  return {
    pid: value.pid,
    ac: value.ac as number | null,
    hpMax: value.hpMax as number | null,
    initMod: value.initMod,
    ...(attacks ? { attacks } : {}),
    ...(value.conSave !== undefined ? { conSave: value.conSave as number } : {}),
    ...(value.saves !== undefined ? { saves: value.saves as Partial<Record<Ability, number>> } : {}),
    ...(value.multi !== undefined ? { multi: value.multi as string[] } : {}),
    ...(value.hp !== undefined ? { hp: value.hp as number } : {}),
    ...(value.temp !== undefined ? { temp: value.temp as number } : {}),
    ...(value.npcId !== undefined ? { npcId: value.npcId as string } : {}),
    ...(resources ? { resources } : {}),
    ...(value.source !== undefined ? { source: value.source as string } : {}),
    ...(value.chase !== undefined ? { chase: value.chase as ChaseValues } : {}),
    ...(value.name !== undefined ? { name: value.name as string } : {}),
    ...(image ? { image } : {}),
  };
}

const isXpValue = (value: unknown): value is number => isInt(value, 0, XP_MAX);

function parseRewardGroup(value: unknown): RewardGroup | null {
  if (!isObject(value) || !only(value, ['pids', 'loot', 'xp'])) return null;
  if (!Array.isArray(value.pids) || value.pids.length === 0 || value.pids.length > 20 || !value.pids.every(isPid)) return null;
  const loot = value.loot === undefined ? undefined : parseLootLines(value.loot);
  if (loot === null || (loot && loot.length > REWARD_LINES_MAX) || (value.xp !== undefined && !isXpValue(value.xp))) return null;
  return { pids: value.pids as string[], ...(loot ? { loot } : {}), ...(value.xp !== undefined ? { xp: value.xp as number } : {}) };
}

export function parseRewardPlan(value: unknown): RewardPlan | null {
  if (!isObject(value) || !only(value, ['t', 'mode', 'groups', 'items', 'coins', 'xp'])) return null;
  if (!(LOOT_MODES as readonly unknown[]).includes(value.mode)) return null;
  if (!Array.isArray(value.groups) || value.groups.length > REWARD_GROUPS_MAX) return null;
  const groups = value.groups.map(parseRewardGroup);
  if (groups.some((group) => group === null)) return null;
  const items = value.items === undefined ? undefined : parseLootLines(value.items);
  const coins = value.coins === undefined ? undefined : parseCoins(value.coins);
  if (items === null || coins === null || (value.xp !== undefined && !isXpValue(value.xp))) return null;
  return {
    mode: value.mode as LootMode,
    groups: groups as RewardGroup[],
    ...(items ? { items } : {}),
    ...(coins ? { coins } : {}),
    ...(value.xp !== undefined ? { xp: value.xp as number } : {}),
  };
}

const STATS_SOURCE = /^(?:srd:[a-z0-9]+(?:-[a-z0-9]+)*|creature:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** One d20, or two with advantage or disadvantage */
export const isD20s = (dice: unknown, mode: unknown): dice is number[] =>
  (ROLL_MODES as readonly unknown[]).includes(mode) && Array.isArray(dice) && dice.length === (mode === 'normal' ? 1 : 2) && dice.every((die) => isInt(die, 1, 20));

/** A rolled formula: the dice must match it (twice the dice on a critical hit) */
export function parseRolled(value: unknown, factor = 1): RolledDice | null {
  if (!isObject(value) || !only(value, ['formula', 'dice', 'mod']) || typeof value.formula !== 'string') return null;
  const formula = parseDamage(value.formula);
  if (!formula || !isInt(value.mod, -30, 300) || value.mod !== formula.modifier) return null;
  const sides = formula.terms.flatMap((term) => Array.from({ length: term.count * factor }, () => term.sides));
  if (!Array.isArray(value.dice) || value.dice.length !== sides.length || !value.dice.every((die, index) => isInt(die, 1, sides[index]))) return null;
  return { formula: value.formula, dice: value.dice as number[], mod: value.mod };
}

export function parseTargets(value: unknown, max = ACTION_TARGETS_MAX): string[] | null {
  if (!Array.isArray(value) || value.length > max || !value.every(isPid)) return null;
  return new Set(value).size === value.length ? (value as string[]) : null;
}

/** A rolled formula as events carry it, checked as readers check it; null when it doesn't fit */
export const parseRolledDice = (value: unknown): RolledDice | null => parseRolled(value);
