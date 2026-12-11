/**
 * Events of a running encounter (phase P5d). Each event is one encrypted
 * row of campaign_encounter_events; the state is derived from the list in
 * the browser (state.ts). Scope 'all' events are read by every member,
 * scope 'gm' events (exact monster values, notes) by DM roles only.
 */
import { ENCOUNTER_SIDES, type EncounterSide } from './prepared';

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
  | { t: 'end' };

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
}

/** Events only DM roles read */
export interface StatsEntry {
  pid: string;
  ac: number | null;
  hpMax: number | null;
  initMod: number;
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
  | { t: 'hp'; pid: string; change: HpChange; amount: number };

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

function parseStatsEntry(value: unknown): StatsEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'ac', 'hpMax', 'initMod']) || !isPid(value.pid) || !isInt(value.initMod, -10, 30)) return null;
  if (value.ac !== null && !isInt(value.ac, 0, 50)) return null;
  if (value.hpMax !== null && !isInt(value.hpMax, 1, 10_000)) return null;
  return { pid: value.pid, ac: value.ac as number | null, hpMax: value.hpMax as number | null, initMod: value.initMod };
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
    case 'pcstate':
      return only(value, ['t', 'pid', 'hp', 'hpMax', 'temp', 'dying', 'dead']) &&
        isPid(value.pid) &&
        isInt(value.hpMax, 1, HP_MAX) &&
        isInt(value.hp, 0, value.hpMax as number) &&
        isInt(value.temp, 0, HP_MAX) &&
        typeof value.dying === 'boolean' &&
        typeof value.dead === 'boolean'
        ? { t: 'pcstate', pid: value.pid, hp: value.hp as number, hpMax: value.hpMax as number, temp: value.temp as number, dying: value.dying, dead: value.dead }
        : null;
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
