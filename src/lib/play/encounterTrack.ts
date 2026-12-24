/**
 * The hit point track of a character in a running encounter, as its play
 * state keeps it (plan 20261215_plan_session_one_feedback.md, S4): the
 * values before the first booked change, the owner's own changes since (as
 * differences, in order) and the values after the last booking. The owner's
 * browser derives the hit points from them and every effect of the fight
 * again on each booking, so a change taken back, however old, counts as if
 * it never happened (`src/lib/encounters/pcTrack.ts`).
 */
import { EXHAUSTION_MAX, TOGGLE_CONDITIONS, type ToggleCondition } from './conditions';
import { hasOnly, isObject } from '../validate';

/** The values of the play state a fight changes */
export interface TrackFields {
  damage: number;
  tempHp: number;
  tempMax: number;
  deathSaves: { successes: number; failures: number };
  conditions: ToggleCondition[];
  exhaustion: number;
  /** Levels among them from a pursuit; absent when none */
  chased?: number;
}

/**
 * A change the owner made on the sheet between two bookings (a potion, a
 * hit point edit, a DM play request): differences for hit points, death
 * saves and Exhaustion, the new value for temporary hit points
 */
export interface OwnChange {
  /** The last encounter event booked before it */
  after: number;
  damage?: number;
  temp?: { tempHp: number; tempMax: number };
  saves?: { successes: number; failures: number };
  on?: ToggleCondition[];
  off?: ToggleCondition[];
  exhaustion?: number;
  chased?: number;
}

export interface EncounterTrack {
  /** Effects up to this event are part of `start` (older play states, or after many own changes) */
  from: number;
  start: TrackFields;
  own: OwnChange[];
  /** The values after the last booking, to tell the owner's own changes apart */
  last: TrackFields;
}

/** At most this many own changes; beyond it the track starts again from the values now */
export const OWN_CHANGES_MAX = 40;
const HP_MAX = 9999;
const SEQ_MAX = 1_000_000;

const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isCount = (value: unknown, max: number): value is number => isInt(value, 0, max);
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]) => Object.keys(value).length === keys.length && hasOnly(value, keys);
const isCondition = (value: unknown): value is ToggleCondition => (TOGGLE_CONDITIONS as readonly unknown[]).includes(value);

function parseConditions(value: unknown): ToggleCondition[] | null {
  if (!Array.isArray(value) || !value.every(isCondition) || new Set(value).size !== value.length) return null;
  return [...value];
}

function parseSaves(value: unknown, min: number): { successes: number; failures: number } | null {
  if (!isObject(value) || !hasExactKeys(value, ['successes', 'failures']) || !isInt(value.successes, min, 3) || !isInt(value.failures, min, 3)) return null;
  return { successes: value.successes, failures: value.failures };
}

export function parseTrackFields(value: unknown): TrackFields | null {
  const keys = ['damage', 'tempHp', 'tempMax', 'deathSaves', 'conditions', 'exhaustion'];
  if (!isObject(value) || !hasExactKeys(value, value.chased === undefined ? keys : [...keys, 'chased'])) return null;
  if (!isInt(value.damage, 0, HP_MAX) || !isInt(value.tempHp, 0, HP_MAX) || !isInt(value.tempMax, 0, HP_MAX) || !isInt(value.exhaustion, 0, EXHAUSTION_MAX)) return null;
  const deathSaves = parseSaves(value.deathSaves, 0);
  const conditions = parseConditions(value.conditions);
  if (!deathSaves || !conditions || (value.chased !== undefined && !isInt(value.chased, 1, value.exhaustion))) return null;
  return { damage: value.damage, tempHp: value.tempHp, tempMax: value.tempMax, deathSaves, conditions, exhaustion: value.exhaustion, ...(value.chased !== undefined ? { chased: value.chased } : {}) };
}

const OWN_KEYS = ['after', 'damage', 'temp', 'saves', 'on', 'off', 'exhaustion', 'chased'];

export function parseOwnChange(value: unknown): OwnChange | null {
  if (!isObject(value) || !hasOnly(value, OWN_KEYS) || !isCount(value.after, SEQ_MAX)) return null;
  const change: OwnChange = { after: value.after };
  if (value.damage !== undefined) {
    if (!isInt(value.damage, -HP_MAX, HP_MAX) || value.damage === 0) return null;
    change.damage = value.damage;
  }
  if (value.temp !== undefined) {
    const temp = value.temp;
    if (!isObject(temp) || !hasExactKeys(temp, ['tempHp', 'tempMax']) || !isInt(temp.tempHp, 0, HP_MAX) || !isInt(temp.tempMax, 0, HP_MAX)) return null;
    change.temp = { tempHp: temp.tempHp, tempMax: temp.tempMax };
  }
  if (value.saves !== undefined) {
    const saves = parseSaves(value.saves, -3);
    if (!saves || (saves.successes === 0 && saves.failures === 0)) return null;
    change.saves = saves;
  }
  for (const key of ['on', 'off'] as const) {
    if (value[key] === undefined) continue;
    const list = parseConditions(value[key]);
    if (!list || list.length === 0) return null;
    change[key] = list;
  }
  if (value.exhaustion !== undefined) {
    if (!isInt(value.exhaustion, -EXHAUSTION_MAX, EXHAUSTION_MAX) || value.exhaustion === 0) return null;
    change.exhaustion = value.exhaustion;
  }
  if (value.chased !== undefined) {
    if (!isInt(value.chased, -EXHAUSTION_MAX, EXHAUSTION_MAX) || value.chased === 0) return null;
    change.chased = value.chased;
  }
  return Object.keys(change).length > 1 ? change : null;
}

export function parseEncounterTrack(value: unknown): EncounterTrack | null {
  if (!isObject(value) || !hasExactKeys(value, ['from', 'start', 'own', 'last']) || !isCount(value.from, SEQ_MAX)) return null;
  const start = parseTrackFields(value.start);
  const last = parseTrackFields(value.last);
  if (!start || !last || !Array.isArray(value.own) || value.own.length > OWN_CHANGES_MAX) return null;
  const own = value.own.map(parseOwnChange);
  if (!own.every((change): change is OwnChange => change !== null)) return null;
  return { from: value.from, start, own, last };
}
