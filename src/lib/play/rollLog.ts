/**
 * The latest dice rolls of the signed-in user, kept on this device only
 * (localStorage, one list per user). It works without a campaign; nothing is
 * sent to the server. Components subscribe through `useRollLog`
 * (src/components/play/useRollLog.ts).
 */
import type { RollMode } from './dice';
import { isObject } from '../validate';

export const ROLL_LOG_LIMIT = 50;

export const ROLL_KINDS = ['check', 'save', 'skill', 'initiative', 'attack', 'damage', 'spell-attack', 'hit-die', 'death-save', 'counter', 'dice'] as const;
export type RollKind = (typeof ROLL_KINDS)[number];

export interface RollEntry {
  id: string;
  /** Epoch milliseconds */
  at: number;
  kind: RollKind;
  /** Character name, empty for free rolls */
  source: string;
  /** What was rolled (skill, weapon, formula), already localized */
  label: string;
  /** What it is among several rolls of the same thing (the damage type), already localized */
  part?: string;
  formula: string;
  mode: RollMode;
  /** Every die rolled; with advantage or disadvantage both d20 */
  dice: number[];
  modifier: number;
  total: number;
  /** Natural 20 or natural 1 on a d20 roll */
  natural?: 'critical' | 'fumble';
}

const storageKey = (userId: string) => `realm-roll-log:${userId}`;
const EVENT = 'realm-roll-log';

const isEntry = (value: unknown): value is RollEntry => {
  if (!isObject(value)) return false;
  const entry = value;
  return (
    typeof entry.id === 'string' &&
    typeof entry.at === 'number' &&
    (ROLL_KINDS as readonly unknown[]).includes(entry.kind) &&
    typeof entry.source === 'string' &&
    typeof entry.label === 'string' &&
    (entry.part === undefined || typeof entry.part === 'string') &&
    typeof entry.formula === 'string' &&
    (entry.mode === 'normal' || entry.mode === 'advantage' || entry.mode === 'disadvantage') &&
    Array.isArray(entry.dice) &&
    entry.dice.every((die) => Number.isInteger(die)) &&
    typeof entry.modifier === 'number' &&
    typeof entry.total === 'number' &&
    (entry.natural === undefined || entry.natural === 'critical' || entry.natural === 'fumble')
  );
};

const cache = new Map<string, { raw: string | null; entries: RollEntry[] }>();
/** The list while nothing is stored (stable, so React sees no change) */
export const EMPTY_ROLL_LOG: RollEntry[] = [];

export function readRollLog(userId: string): RollEntry[] {
  if (typeof localStorage === 'undefined') return EMPTY_ROLL_LOG;
  const raw = localStorage.getItem(storageKey(userId));
  const cached = cache.get(userId);
  if (cached && cached.raw === raw) return cached.entries;
  let entries: RollEntry[];
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    entries = Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, ROLL_LOG_LIMIT) : EMPTY_ROLL_LOG;
  } catch {
    entries = EMPTY_ROLL_LOG;
  }
  cache.set(userId, { raw, entries });
  return entries;
}

function write(userId: string, entries: RollEntry[]): void {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(entries.slice(0, ROLL_LOG_LIMIT)));
  } catch {
    // Storage full or disabled: the roll still shows as a toast
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: userId }));
}

/** Adds a roll at the top of the list */
export function pushRoll(userId: string, entry: Omit<RollEntry, 'id' | 'at'>): RollEntry {
  const full: RollEntry = { ...entry, id: crypto.randomUUID(), at: Date.now() };
  write(userId, [full, ...readRollLog(userId)]);
  return full;
}

/** Empties the list and returns what it held, so the caller can offer undo */
export function clearRollLog(userId: string): RollEntry[] {
  const cleared = readRollLog(userId);
  write(userId, []);
  return cleared;
}

/** Puts cleared rolls back below the rolls made since the clear */
export function restoreRollLog(userId: string, cleared: readonly RollEntry[]): void {
  const current = readRollLog(userId);
  const known = new Set(current.map((entry) => entry.id));
  write(userId, [...current, ...cleared.filter((entry) => !known.has(entry.id))]);
}

/** Calls `callback` whenever a roll log changes, in this tab or another */
export function subscribeRollLog(callback: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith('realm-roll-log:')) callback();
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener('storage', onStorage);
  };
}
