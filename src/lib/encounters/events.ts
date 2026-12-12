/**
 * Events of a running encounter (phase P5d). Each event is one encrypted
 * row of campaign_encounter_events; the state is derived from the list in
 * the browser (state.ts). Scope 'all' events are read by every member,
 * scope 'gm' events (exact monster values, notes) by DM roles only.
 */
import { ENCOUNTER_SIDES, type EncounterSide } from './prepared';
import { parseDice, type DiceFormula } from '../play/dice';
import { TOGGLE_CONDITIONS, type ToggleCondition } from '../play/conditions';

export const EVENT_VERSION = 1;
export const COMBATANT_NAME_MAX = 80;
export const COMBATANTS_MAX = 120;
export const TITLE_MAX = 120;

export const COMBATANT_KINDS = ['pc', 'npc', 'monster'] as const;
export type CombatantKind = (typeof COMBATANT_KINDS)[number];

/** What players see of a monster's health (plan section 6: a description, not hit points) */
export const HEALTH_STATES = ['unhurt', 'scratched', 'bloodied', 'nearly', 'defeated'] as const;
export type HealthState = (typeof HEALTH_STATES)[number];

export interface JoinedCombatant {
  /** Id within the encounter */
  pid: string;
  name: string;
  side: EncounterSide;
  kind: CombatantKind;
  /** Player characters: the character, whose owner rolls its initiative */
  characterId?: string;
  /** Surprised: initiative is rolled with disadvantage (SRD 5.2.1) */
  surprised?: boolean;
}

export interface Revealed {
  ac: number;
  hp: number;
  hpMax: number;
}

/** Events everyone reads */
export type PublicEvent =
  | { t: 'start'; title: string }
  | { t: 'join'; combatants: JoinedCombatant[] }
  | { t: 'leave'; pid: string }
  /** `dice`: the d20s rolled (two with advantage or disadvantage); `value` = kept die + `mod` */
  | { t: 'init'; pid: string; value: number; dice: number[]; mod: number }
  /** Several initiatives at once (DM roles: monsters at the start, "roll the missing") */
  | { t: 'inits'; rolls: InitEntry[] }
  | { t: 'order'; pids: string[] }
  | { t: 'turn'; pid: string; round: number }
  | { t: 'health'; pid: string; state: HealthState }
  | ({ t: 'reveal'; pid: string } & Revealed)
  | { t: 'hide'; pid: string }
  /** DM roles change a player character's hit points; the owner's browser books it into the sheet (phase P6b) */
  | { t: 'pchp'; pid: string; change: PcHpChange; amount: number; critical?: true }
  /** The owner's browser reports the character's hit points after a change */
  | ({ t: 'pcstate'; pid: string } & PcHitPoints)
  /** An attack roll with its damage roll (phase P6c); DM roles resolve it against the target's AC */
  | AttackEvent
  /** DM roles: outcome and damage of an attack; `override` replaces an earlier outcome */
  | { t: 'resolve'; attack: number; outcome: AttackOutcome; amount: number; override?: true }
  /** A condition on or off (phase P6d); for player characters it is booked into the sheet */
  | { t: 'cond'; pid: string; condition: ToggleCondition; on: boolean }
  /** Concentration starts or ends */
  | { t: 'conc'; pid: string; on: boolean }
  /** Constitution save to keep concentration after damage; below the DC it ends */
  | { t: 'concsave'; pid: string; dc: number; mode: AttackMode; dice: number[]; mod: number }
  /** A death save of a player character at 0 hit points; booked into the sheet */
  | { t: 'deathsave'; pid: string; die: number }
  | { t: 'end' };

/** DC of the Constitution save after damage (SRD 5.2.1): 10 or half the damage, at most 30 */
export const concentrationDc = (damage: number) => Math.min(30, Math.max(10, Math.floor(damage / 2)));

export const ROLL_MODES = ['normal', 'advantage', 'disadvantage'] as const;
export type AttackMode = (typeof ROLL_MODES)[number];
export const ATTACK_NAME_MAX = 80;

export interface AttackEvent {
  t: 'attack';
  /** Attacker */
  pid: string;
  target: string;
  name: string;
  mode: AttackMode;
  /** One d20, two with advantage or disadvantage */
  dice: number[];
  mod: number;
  /** Damage roll; dice doubled on a natural 20 */
  damage: { formula: string; dice: number[]; mod: number } | null;
}

/** 'half': resistance or a saved effect; 'none': the DM rules it has no effect */
export const ATTACK_OUTCOMES = ['hit', 'miss', 'half', 'none'] as const;
export type AttackOutcome = (typeof ATTACK_OUTCOMES)[number];

/** An attack option of a combatant (sheet weapons, stat block actions, entered by hand) */
export interface AttackOption {
  name: string;
  toHit: number;
  /** Damage formula (`1d8+3`), null when the attack deals none */
  damage: string | null;
}

export const ATTACK_OPTIONS_MAX = 8;

/** Damage as dice (`1d8+3`) or a fixed amount (`2`, Unarmed Strike) */
export function parseDamage(text: string): DiceFormula | null {
  const fixed = /^\d{1,3}$/.exec(text.trim());
  return fixed ? { terms: [], modifier: Number(text.trim()) } : parseDice(text);
}

/** The d20 that counts */
export const naturalOf = (mode: AttackMode, dice: readonly number[]) => (mode === 'advantage' ? Math.max(...dice) : mode === 'disadvantage' ? Math.min(...dice) : dice[0]);
export const attackTotal = (event: Pick<AttackEvent, 'mode' | 'dice' | 'mod'>) => naturalOf(event.mode, event.dice) + event.mod;
export const isCritical = (event: Pick<AttackEvent, 'mode' | 'dice'>) => naturalOf(event.mode, event.dice) === 20;
export const damageTotal = (event: Pick<AttackEvent, 'damage'>) => (event.damage ? Math.max(0, event.damage.dice.reduce((sum, die) => sum + die, 0) + event.damage.mod) : 0);

/**
 * Outcome against an armor class (SRD 5.2.1): a natural 20 always hits, a
 * natural 1 always misses, otherwise the total must reach the AC.
 */
export function attackOutcome(event: Pick<AttackEvent, 'mode' | 'dice' | 'mod'>, ac: number): 'hit' | 'miss' {
  const natural = naturalOf(event.mode, event.dice);
  if (natural === 20) return 'hit';
  if (natural === 1) return 'miss';
  return attackTotal(event) >= ac ? 'hit' : 'miss';
}

/** Damage an outcome applies */
export const outcomeAmount = (outcome: AttackOutcome, damage: number) => (outcome === 'hit' ? damage : outcome === 'half' ? Math.floor(damage / 2) : 0);

export const PC_HP_CHANGES = ['damage', 'heal', 'temp'] as const;
export type PcHpChange = (typeof PC_HP_CHANGES)[number];

/** Hit points of a player character as its sheet has them */
export interface PcHitPoints {
  hp: number;
  hpMax: number;
  temp: number;
  /** At 0 hit points and not stable */
  dying: boolean;
  dead: boolean;
  /** Conditions set on the sheet (phase P6d) */
  conditions: ToggleCondition[];
  deathSaves: { successes: number; failures: number };
}

/** Events only DM roles read */
export interface StatsEntry {
  pid: string;
  ac: number | null;
  hpMax: number | null;
  initMod: number;
  /** Attacks from the stat block (phase P6c); absent when none */
  attacks?: AttackOption[];
  /** Constitution save bonus from the stat block (phase P6d) */
  conSave?: number;
  /** Current hit points when below the maximum (NPCs enter wounded) */
  hp?: number;
  /** Temporary hit points at the start */
  temp?: number;
  /** NPCs: the NPC behind the combatant (kept from players, unlike `characterId`) */
  npcId?: string;
  /** Limited abilities of the stat block: legendary actions and resistances, Recharge, X/Day */
  resources?: ResourceEntry[];
  /** Monsters: the stat block behind the combatant (`srd:<slug>` or `creature:<id>`), for loot and XP (phase L4) */
  source?: string;
}

/** Legendary Actions and Legendary Resistance; other keys name a limited stat block entry */
export const LEGENDARY_ACTIONS = 'legendary-actions';
export const LEGENDARY_RESISTANCE = 'legendary-resistance';
export const RESOURCE_RESETS = ['turn', 'recharge', 'day'] as const;
/** When spent uses return: at the start of the creature's turn, on a d6 roll at its start, or not in this fight */
export type ResourceReset = (typeof RESOURCE_RESETS)[number];
export const RESOURCES_MAX = 16;
const RESOURCE_KEY_MAX = 160;
const RESOURCE_USES_MAX = 20;

/** A limited ability of a stat block, as DM roles track it in an encounter */
export interface ResourceEntry {
  key: string;
  /** Entry name as printed (absent for the legendary counters, which the UI names) */
  name?: string;
  max: number;
  reset: ResourceReset;
  /** Recharge: the lowest d6 result that regains it */
  min?: number;
  /** Uses spent when the encounter starts (NPCs bring them from their play state) */
  spent?: number;
}

export interface InitEntry {
  pid: string;
  value: number;
  dice: number[];
  mod: number;
}

/** Hit point changes DM roles make to monsters and NPCs (phase P6a) */
export const HP_CHANGES = ['damage', 'heal', 'temp', 'max'] as const;
export type HpChange = (typeof HP_CHANGES)[number];
export const HP_MAX = 10_000;

export type DmEvent =
  | { t: 'stats'; entries: StatsEntry[] }
  | { t: 'notes'; text: string }
  /** 'temp' sets temporary hit points (they don't stack), 'max' sets the maximum (NPCs without values) */
  | { t: 'hp'; pid: string; change: HpChange; amount: number }
  /** A use of a limited ability spent (+1) or given back (-1) */
  | { t: 'use'; pid: string; key: string; delta: 1 | -1 }
  /** The d6 for a Recharge ability at the start of the creature's turn */
  | { t: 'recharge'; pid: string; key: string; die: number };

/** Hit points DM roles track for a monster or NPC */
export interface HitPoints {
  hp: number;
  hpMax: number;
  temp: number;
}

/** Applies one change; temporary hit points absorb damage first (SRD 5.2.1) */
export function applyHpChange(current: HitPoints | null, change: HpChange, amount: number): HitPoints | null {
  if (change === 'max') return { hpMax: amount, hp: current ? Math.min(amount, current.hp + Math.max(0, amount - current.hpMax)) : amount, temp: current?.temp ?? 0 };
  if (!current) return null;
  switch (change) {
    case 'damage': {
      const absorbed = Math.min(current.temp, amount);
      return { ...current, temp: current.temp - absorbed, hp: Math.max(0, current.hp - (amount - absorbed)) };
    }
    case 'heal':
      return { ...current, hp: Math.min(current.hpMax, current.hp + amount) };
    case 'temp':
      return { ...current, temp: amount };
  }
}

/**
 * What players see, derived from the hit points: unhurt at full, scratched
 * above half, bloodied above a quarter, nearly defeated above 0, defeated at 0.
 */
export function healthOf(hp: number, hpMax: number): HealthState {
  if (hp <= 0) return 'defeated';
  if (hp >= hpMax) return 'unhurt';
  if (hp * 2 > hpMax) return 'scratched';
  if (hp * 4 > hpMax) return 'bloodied';
  return 'nearly';
}

export type EventScope = 'all' | 'gm';

export interface EventEnvelopeBody {
  v: typeof EVENT_VERSION;
  event: PublicEvent | DmEvent;
}

/** A decrypted event with what the server says about it */
export interface EncounterEvent {
  seq: number;
  authorId: string | null;
  scope: EventScope;
  createdAt: string;
  event: PublicEvent | DmEvent;
}

const PID = /^[a-z0-9]{1,16}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Unknown = Record<string, unknown>;
const isObject = (value: unknown): value is Unknown => typeof value === 'object' && value !== null && !Array.isArray(value);
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;
const isPid = (value: unknown): value is string => typeof value === 'string' && PID.test(value);
const isCondition = (value: unknown): value is ToggleCondition => (TOGGLE_CONDITIONS as readonly unknown[]).includes(value);
const only = (record: Unknown, keys: readonly string[]): boolean => Object.keys(record).every((key) => keys.includes(key));

function parseCombatant(value: unknown): JoinedCombatant | null {
  if (!isObject(value) || !only(value, ['pid', 'name', 'side', 'kind', 'characterId', 'surprised'])) return null;
  const { pid, name, side, kind, characterId, surprised } = value;
  if (!isPid(pid) || !isText(name, COMBATANT_NAME_MAX)) return null;
  if (!(ENCOUNTER_SIDES as readonly unknown[]).includes(side) || !(COMBATANT_KINDS as readonly unknown[]).includes(kind)) return null;
  if (characterId !== undefined && (kind !== 'pc' || typeof characterId !== 'string' || !UUID.test(characterId))) return null;
  if (surprised !== undefined && surprised !== true) return null;
  return {
    pid,
    name,
    side: side as EncounterSide,
    kind: kind as CombatantKind,
    ...(characterId !== undefined ? { characterId: characterId as string } : {}),
    ...(surprised ? { surprised: true } : {}),
  };
}

/** The value is one of the dice plus the modifier (values set by hand are shaped the same way) */
function parseInitEntry(value: unknown): InitEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'value', 'dice', 'mod'])) return null;
  const { pid, dice, mod } = value;
  if (!isPid(pid) || !isInt(mod, -10, 40) || !isInt(value.value, -9, 60)) return null;
  if (!Array.isArray(dice) || dice.length < 1 || dice.length > 2 || !dice.every((die) => isInt(die, 1, 20))) return null;
  if (!dice.some((die) => die + mod === value.value)) return null;
  return { pid, value: value.value as number, dice: dice as number[], mod };
}

export function parseAttackOption(value: unknown): AttackOption | null {
  if (!isObject(value) || !only(value, ['name', 'toHit', 'damage']) || !isText(value.name, ATTACK_NAME_MAX) || !isInt(value.toHit, -10, 30)) return null;
  if (value.damage !== null && (typeof value.damage !== 'string' || !parseDamage(value.damage))) return null;
  return { name: value.name, toHit: value.toHit, damage: value.damage as string | null };
}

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

function parseStatsEntry(value: unknown): StatsEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'ac', 'hpMax', 'initMod', 'attacks', 'conSave', 'hp', 'temp', 'npcId', 'resources', 'source']) || !isPid(value.pid) || !isInt(value.initMod, -10, 30)) return null;
  if (value.source !== undefined && (typeof value.source !== 'string' || !STATS_SOURCE.test(value.source))) return null;
  if (value.conSave !== undefined && !isInt(value.conSave, -10, 30)) return null;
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
    ...(value.hp !== undefined ? { hp: value.hp as number } : {}),
    ...(value.temp !== undefined ? { temp: value.temp as number } : {}),
    ...(value.npcId !== undefined ? { npcId: value.npcId as string } : {}),
    ...(resources ? { resources } : {}),
    ...(value.source !== undefined ? { source: value.source as string } : {}),
  };
}

const STATS_SOURCE = /^(?:srd:[a-z0-9]+(?:-[a-z0-9]+)*|creature:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

/** The damage dice must match the formula (twice the dice on a natural 20) */
function parseAttack(value: Unknown): AttackEvent | null {
  if (!only(value, ['t', 'pid', 'target', 'name', 'mode', 'dice', 'mod', 'damage'])) return null;
  const { pid, target, name, mode, dice, mod, damage } = value;
  if (!isPid(pid) || !isPid(target) || !isText(name, ATTACK_NAME_MAX) || !(ROLL_MODES as readonly unknown[]).includes(mode) || !isInt(mod, -10, 30)) return null;
  const count = mode === 'normal' ? 1 : 2;
  if (!Array.isArray(dice) || dice.length !== count || !dice.every((die) => isInt(die, 1, 20))) return null;
  const attackMode = mode as AttackMode;
  if (damage === null) return { t: 'attack', pid, target, name, mode: attackMode, dice: dice as number[], mod, damage: null };
  if (!isObject(damage) || !only(damage, ['formula', 'dice', 'mod']) || typeof damage.formula !== 'string') return null;
  const formula = parseDamage(damage.formula);
  if (!formula || !isInt(damage.mod, -30, 300) || damage.mod !== formula.modifier) return null;
  const factor = naturalOf(attackMode, dice as number[]) === 20 ? 2 : 1;
  const sides = formula.terms.flatMap((term) => Array.from({ length: term.count * factor }, () => term.sides));
  if (!Array.isArray(damage.dice) || damage.dice.length !== sides.length || !damage.dice.every((die, index) => isInt(die, 1, sides[index]))) return null;
  return { t: 'attack', pid, target, name, mode: attackMode, dice: dice as number[], mod, damage: { formula: damage.formula, dice: damage.dice as number[], mod: damage.mod } };
}

export function parsePublicEvent(value: unknown): PublicEvent | null {
  if (!isObject(value)) return null;
  switch (value.t) {
    case 'start':
      return only(value, ['t', 'title']) && isText(value.title, TITLE_MAX) ? { t: 'start', title: value.title } : null;
    case 'join': {
      if (!only(value, ['t', 'combatants']) || !Array.isArray(value.combatants) || value.combatants.length === 0 || value.combatants.length > COMBATANTS_MAX) return null;
      const combatants = value.combatants.map(parseCombatant);
      if (combatants.some((item) => item === null)) return null;
      const list = combatants as JoinedCombatant[];
      return new Set(list.map((item) => item.pid)).size === list.length ? { t: 'join', combatants: list } : null;
    }
    case 'leave':
    case 'hide':
      return only(value, ['t', 'pid']) && isPid(value.pid) ? { t: value.t, pid: value.pid } : null;
    case 'init': {
      if (!only(value, ['t', 'pid', 'value', 'dice', 'mod'])) return null;
      const entry = parseInitEntry({ pid: value.pid, value: value.value, dice: value.dice, mod: value.mod });
      return entry ? { t: 'init', ...entry } : null;
    }
    case 'inits': {
      if (!only(value, ['t', 'rolls']) || !Array.isArray(value.rolls) || value.rolls.length === 0 || value.rolls.length > COMBATANTS_MAX) return null;
      const rolls = value.rolls.map(parseInitEntry);
      return rolls.every((item) => item !== null) ? { t: 'inits', rolls: rolls as InitEntry[] } : null;
    }
    case 'order': {
      if (!only(value, ['t', 'pids']) || !Array.isArray(value.pids) || value.pids.length > COMBATANTS_MAX || !value.pids.every(isPid)) return null;
      return new Set(value.pids).size === value.pids.length ? { t: 'order', pids: value.pids as string[] } : null;
    }
    case 'turn':
      return only(value, ['t', 'pid', 'round']) && isPid(value.pid) && isInt(value.round, 1, 10_000) ? { t: 'turn', pid: value.pid, round: value.round } : null;
    case 'health':
      return only(value, ['t', 'pid', 'state']) && isPid(value.pid) && (HEALTH_STATES as readonly unknown[]).includes(value.state)
        ? { t: 'health', pid: value.pid, state: value.state as HealthState }
        : null;
    case 'reveal':
      return only(value, ['t', 'pid', 'ac', 'hp', 'hpMax']) && isPid(value.pid) && isInt(value.ac, 0, 50) && isInt(value.hpMax, 1, 10_000) && isInt(value.hp, 0, value.hpMax as number)
        ? { t: 'reveal', pid: value.pid, ac: value.ac as number, hp: value.hp as number, hpMax: value.hpMax as number }
        : null;
    case 'pchp':
      if (!only(value, ['t', 'pid', 'change', 'amount', 'critical']) || !isPid(value.pid) || !(PC_HP_CHANGES as readonly unknown[]).includes(value.change)) return null;
      if (!isInt(value.amount, value.change === 'temp' ? 0 : 1, HP_MAX) || (value.critical !== undefined && (value.critical !== true || value.change !== 'damage'))) return null;
      return { t: 'pchp', pid: value.pid, change: value.change as PcHpChange, amount: value.amount, ...(value.critical ? { critical: true as const } : {}) };
    case 'pcstate': {
      if (!only(value, ['t', 'pid', 'hp', 'hpMax', 'temp', 'dying', 'dead', 'conditions', 'deathSaves']) || !isPid(value.pid)) return null;
      if (!isInt(value.hpMax, 1, HP_MAX) || !isInt(value.hp, 0, value.hpMax as number) || !isInt(value.temp, 0, HP_MAX) || typeof value.dying !== 'boolean' || typeof value.dead !== 'boolean') return null;
      const { conditions, deathSaves } = value;
      if (!Array.isArray(conditions) || !conditions.every(isCondition) || new Set(conditions).size !== conditions.length) return null;
      if (!isObject(deathSaves) || !only(deathSaves, ['successes', 'failures']) || !isInt(deathSaves.successes, 0, 3) || !isInt(deathSaves.failures, 0, 3)) return null;
      return {
        t: 'pcstate',
        pid: value.pid,
        hp: value.hp as number,
        hpMax: value.hpMax as number,
        temp: value.temp as number,
        dying: value.dying,
        dead: value.dead,
        conditions: conditions as ToggleCondition[],
        deathSaves: { successes: deathSaves.successes, failures: deathSaves.failures },
      };
    }
    case 'cond':
      return only(value, ['t', 'pid', 'condition', 'on']) && isPid(value.pid) && isCondition(value.condition) && typeof value.on === 'boolean'
        ? { t: 'cond', pid: value.pid, condition: value.condition, on: value.on }
        : null;
    case 'conc':
      return only(value, ['t', 'pid', 'on']) && isPid(value.pid) && typeof value.on === 'boolean' ? { t: 'conc', pid: value.pid, on: value.on } : null;
    case 'concsave': {
      if (!only(value, ['t', 'pid', 'dc', 'mode', 'dice', 'mod']) || !isPid(value.pid) || !isInt(value.dc, 10, 30) || !isInt(value.mod, -10, 30)) return null;
      if (!(ROLL_MODES as readonly unknown[]).includes(value.mode)) return null;
      const count = value.mode === 'normal' ? 1 : 2;
      if (!Array.isArray(value.dice) || value.dice.length !== count || !value.dice.every((die) => isInt(die, 1, 20))) return null;
      return { t: 'concsave', pid: value.pid, dc: value.dc, mode: value.mode as AttackMode, dice: value.dice as number[], mod: value.mod };
    }
    case 'deathsave':
      return only(value, ['t', 'pid', 'die']) && isPid(value.pid) && isInt(value.die, 1, 20) ? { t: 'deathsave', pid: value.pid, die: value.die } : null;
    case 'attack':
      return parseAttack(value);
    case 'resolve':
      if (!only(value, ['t', 'attack', 'outcome', 'amount', 'override']) || !isInt(value.attack, 1, 1_000_000) || !(ATTACK_OUTCOMES as readonly unknown[]).includes(value.outcome)) return null;
      if (!isInt(value.amount, 0, HP_MAX) || (value.override !== undefined && value.override !== true)) return null;
      return { t: 'resolve', attack: value.attack, outcome: value.outcome as AttackOutcome, amount: value.amount, ...(value.override ? { override: true as const } : {}) };
    case 'end':
      return only(value, ['t']) ? { t: 'end' } : null;
    default:
      return null;
  }
}

export function parseDmEvent(value: unknown): DmEvent | null {
  if (!isObject(value)) return null;
  if (value.t === 'stats') {
    if (!only(value, ['t', 'entries']) || !Array.isArray(value.entries) || value.entries.length === 0 || value.entries.length > COMBATANTS_MAX) return null;
    const entries = value.entries.map(parseStatsEntry);
    return entries.every((item) => item !== null) ? { t: 'stats', entries: entries as StatsEntry[] } : null;
  }
  if (value.t === 'notes') return only(value, ['t', 'text']) && isText(value.text, 4000) ? { t: 'notes', text: value.text } : null;
  if (value.t === 'use') {
    return only(value, ['t', 'pid', 'key', 'delta']) && isPid(value.pid) && isText(value.key, RESOURCE_KEY_MAX) && (value.delta === 1 || value.delta === -1)
      ? { t: 'use', pid: value.pid, key: value.key, delta: value.delta }
      : null;
  }
  if (value.t === 'recharge') {
    return only(value, ['t', 'pid', 'key', 'die']) && isPid(value.pid) && isText(value.key, RESOURCE_KEY_MAX) && isInt(value.die, 1, 6)
      ? { t: 'recharge', pid: value.pid, key: value.key, die: value.die }
      : null;
  }
  if (value.t === 'hp') {
    if (!only(value, ['t', 'pid', 'change', 'amount']) || !isPid(value.pid) || !(HP_CHANGES as readonly unknown[]).includes(value.change)) return null;
    const min = value.change === 'max' ? 1 : value.change === 'temp' ? 0 : 1;
    return isInt(value.amount, min, HP_MAX) ? { t: 'hp', pid: value.pid, change: value.change as HpChange, amount: value.amount } : null;
  }
  return null;
}

/** Validates a decrypted envelope for its scope; null when it doesn't parse */
export function parseEventBody(value: unknown, scope: EventScope): PublicEvent | DmEvent | null {
  if (!isObject(value) || value.v !== EVENT_VERSION || !only(value, ['v', 'event'])) return null;
  return scope === 'all' ? parsePublicEvent(value.event) : parseDmEvent(value.event);
}

/** A short random id for a combatant */
export function newPid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join('');
}

/** A fair d6 (crypto.getRandomValues, no modulo bias) */
export function rollD6(): number {
  const buffer = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < 252) return (buffer[0] % 6) + 1;
  }
}

/** A fair d20 (crypto.getRandomValues, no modulo bias) */
export function rollD20(): number {
  const buffer = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < 240) return (buffer[0] % 20) + 1;
  }
}

export interface InitiativeRoll {
  dice: number[];
  mod: number;
  value: number;
}

/** Initiative roll: two d20 with disadvantage (surprised), the lower one counts */
export function rollInitiative(mod: number, surprised = false): InitiativeRoll {
  const dice = surprised ? [rollD20(), rollD20()] : [rollD20()];
  return { dice, mod, value: Math.min(...dice) + mod };
}

/** A value a DM role sets by hand, shaped as a die plus a modifier */
export function manualInitiative(value: number): InitiativeRoll {
  const die = Math.min(20, Math.max(1, value));
  return { dice: [die], mod: value - die, value };
}
