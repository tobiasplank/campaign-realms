/**
 * Packs of a character (the containers under the paper doll): which items
 * sit in which Backpack, Sack or Pouch, the name the player gives a pack and
 * the companion that carries it. Packing changes no holdings (the ledger
 * stays as it is); it only sorts them, so it lives in the play state.
 *
 * A pack is one container the character holds, keyed `<ref>#<n>` (the
 * second Backpack is `srd:item:backpack#2`). When a container is traded
 * away, its pack goes and the contents count as loose again; lines are
 * clamped to what the character still holds.
 */
import type { ItemData } from '../srd/schema.ts';
import { itemUse } from '../items/use.ts';
import { carriedWeight } from '../items/load.ts';
import { isObject } from '../validate.ts';

export interface PackLine {
  ref: string;
  condition?: string;
  quantity: number;
}

export interface Pack {
  /** The player's name for it ("Mule bags") */
  name?: string;
  /** Companion id of the creature carrying it */
  companion?: string;
  items: PackLine[];
}

export type Packs = Record<string, Pack>;

type ItemOf = (ref: string) => { ref?: string; data: ItemData } | null | undefined;
type Line = { ref: string; condition?: string };

const sameLine = (a: Line, b: Line) => a.ref === b.ref && (a.condition ?? null) === (b.condition ?? null);

/** A container the character holds: its pack key and the item */
export interface Container {
  key: string;
  ref: string;
  /** 1-based, among the containers of the same item */
  index: number;
  capacity: number;
  /** The condition of this piece, where the campaign tracks conditions */
  condition?: string;
}

/** The containers among held lines (lines of one item in several conditions count together) */
export function containersOf(lines: readonly (Line & { quantity: number })[], itemOf: ItemOf): Container[] {
  const byRef = new Map<string, (Line & { quantity: number })[]>();
  for (const line of lines) byRef.set(line.ref, [...(byRef.get(line.ref) ?? []), line]);
  return [...byRef].flatMap(([ref, held]) => {
    const capacity = itemUse(itemOf(ref)).container?.capacity;
    if (!capacity) return [];
    const pieces = held.flatMap(({ quantity, condition }) => Array.from({ length: Math.max(0, quantity) }, () => (condition ? { condition } : {})));
    return pieces.map((piece, index) => ({ key: `${ref}#${index + 1}`, ref, index: index + 1, capacity, ...piece }));
  });
}

export const isContainer = (ref: string, itemOf: ItemOf) => !!itemUse(itemOf(ref)).container;

/** Whoever gets these things finds a container empty and the rest beside it: packing is each owner's own */
export const arrivesLoose = (items: readonly ({ ref: string } | { name: string })[], itemOf: ItemOf) => items.length > 1 && items.some((item) => 'ref' in item && isContainer(item.ref, itemOf));

/**
 * The packs as they are now: packs of containers no longer held go, empty
 * lines go, and lines are cut down so no item is packed more often than the
 * character holds it.
 */
export function packsNow(packs: Packs | undefined, containers: readonly Container[], heldOf: (line: Line) => number): Packs {
  const result: Packs = {};
  const used = new Map<string, number>();
  for (const container of containers) {
    const pack = packs?.[container.key];
    if (!pack) continue;
    const items: PackLine[] = [];
    for (const line of pack.items) {
      const key = `${line.ref}|${line.condition ?? ''}`;
      const left = heldOf(line) - (used.get(key) ?? 0);
      const quantity = Math.min(line.quantity, left);
      if (quantity <= 0) continue;
      used.set(key, (used.get(key) ?? 0) + quantity);
      items.push({ ...line, quantity });
    }
    result[container.key] = { ...(pack.name ? { name: pack.name } : {}), ...(pack.companion ? { companion: pack.companion } : {}), items };
  }
  return result;
}

/** How many of a line sit in packs */
export const packedCount = (packs: Packs, line: Line) =>
  Object.values(packs).reduce((sum, pack) => sum + pack.items.filter((entry) => sameLine(entry, line)).reduce((count, entry) => count + entry.quantity, 0), 0);

const withPack = (packs: Packs, key: string, change: (pack: Pack) => Pack): Packs => ({ ...packs, [key]: change(packs[key] ?? { items: [] }) });

/**
 * Moves `quantity` of a line into the pack `key`; taken first from loose
 * items, then from other packs. Containers don't go into packs.
 */
export function packItem(packs: Packs, key: string, line: Line, quantity: number, held: number): Packs {
  if (quantity <= 0 || key.startsWith(`${line.ref}#`)) return packs;
  let next = packs;
  let loose = held - packedCount(packs, line);
  let missing = Math.max(0, quantity - loose);
  // Take what loose items don't cover from the other packs
  for (const [other, pack] of Object.entries(next)) {
    if (missing <= 0 || other === key) continue;
    const entry = pack.items.find((item) => sameLine(item, line));
    if (!entry) continue;
    const take = Math.min(entry.quantity, missing);
    next = unpackItem(next, other, line, take);
    missing -= take;
    loose += take;
  }
  const amount = Math.min(quantity, loose);
  if (amount <= 0) return next;
  return withPack(next, key, (pack) => {
    const entry = pack.items.find((item) => sameLine(item, line));
    const plain = { ref: line.ref, ...(line.condition ? { condition: line.condition } : {}) };
    return {
      ...pack,
      items: entry ? pack.items.map((item) => (item === entry ? { ...item, quantity: item.quantity + amount } : item)) : [...pack.items, { ...plain, quantity: amount }],
    };
  });
}

/** Takes `quantity` of a line out of the pack `key` (loose again) */
export function unpackItem(packs: Packs, key: string, line: Line, quantity: number): Packs {
  const pack = packs[key];
  if (!pack) return packs;
  return {
    ...packs,
    [key]: {
      ...pack,
      items: pack.items.flatMap((item) => (!sameLine(item, line) ? [item] : item.quantity > quantity ? [{ ...item, quantity: item.quantity - quantity }] : [])),
    },
  };
}

/**
 * Puts a line into the pack `key`: from another pack (`from`) everything of it
 * there, from an equipment slot (`fromSlot`) that one piece, otherwise every
 * loose piece, or what the other packs hold when none is loose. Worn pieces
 * (`worn` of `held`) stay where they are.
 */
export function moveToPack(packs: Packs, key: string, line: Line & { from?: string; fromSlot?: string }, held: number, worn: number): Packs {
  if (line.from) {
    const quantity = packs[line.from]?.items.find((entry) => sameLine(entry, line))?.quantity ?? 0;
    if (quantity <= 0) return packs;
    return packItem(unpackItem(packs, line.from, line, quantity), key, line, quantity, held - worn);
  }
  // It comes off in the same step, so it counts as loose
  if (line.fromSlot) return packItem(packs, key, line, 1, held - worn + 1);
  const free = held - worn;
  const loose = Math.max(0, free - packedCount(packs, line));
  return packItem(packs, key, line, loose || free, free);
}

export const renamePack = (packs: Packs, key: string, name: string): Packs =>
  withPack(packs, key, (pack) => {
    const { name: _old, ...rest } = pack;
    const trimmed = name.trim().slice(0, 60);
    return trimmed ? { ...rest, name: trimmed } : rest;
  });

export const assignPack = (packs: Packs, key: string, companion: string | null): Packs =>
  withPack(packs, key, (pack) => {
    const { companion: _old, ...rest } = pack;
    return companion ? { ...rest, companion } : rest;
  });

/** What lies in the containers of a line when `count` of them go: the last ones, as `packsNow` drops their packs too */
export function contentsOf(packs: Packs, containers: readonly Container[], line: Line, count: number): PackLine[] {
  const going = count > 0 ? containers.filter((container) => sameLine(container, line)).slice(-count) : [];
  return going.reduce<PackLine[]>(
    (lines, { key }) =>
      (packs[key]?.items ?? []).reduce((sum, item) => {
        const same = sum.find((entry) => sameLine(entry, item));
        return same ? sum.map((entry) => (entry === same ? { ...entry, quantity: entry.quantity + item.quantity } : entry)) : [...sum, item];
      }, lines),
    [],
  );
}

/** Weight of a pack's contents in pounds, as the carried weight counts it (`carriedWeight`: empty vessels plus their water) */
export const packWeight = (pack: Pack, itemOf: ItemOf, liquids?: Record<string, number>) => carriedWeight(pack.items, itemOf, 0, liquids);

const KEY = /^[a-z0-9:@._-]{1,200}#[0-9]{1,3}$/i;
const REF = /^[a-z0-9:@._-]{1,200}$/i;
const STAGE = /^[a-z0-9][a-z0-9-]{0,39}$/i;
const ID = /^[a-z0-9_-]{1,80}$/i;

/** Strict parser of stored packs; null when anything is off */
export function parsePacks(value: unknown): Packs | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > 50) return null;
  const result: Packs = {};
  for (const [key, raw] of entries) {
    if (!KEY.test(key) || !isObject(raw)) return null;
    const { name, companion, items, ...rest } = raw;
    if (Object.keys(rest).length > 0) return null;
    if (name !== undefined && (typeof name !== 'string' || name.length === 0 || name.length > 60)) return null;
    if (companion !== undefined && (typeof companion !== 'string' || !ID.test(companion))) return null;
    if (!Array.isArray(items) || items.length > 200) return null;
    const lines: PackLine[] = [];
    for (const item of items) {
      if (!isObject(item)) return null;
      const { ref, condition, quantity, ...extra } = item;
      if (Object.keys(extra).length > 0 || typeof ref !== 'string' || !REF.test(ref)) return null;
      if (condition !== undefined && (typeof condition !== 'string' || !STAGE.test(condition))) return null;
      if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 100000) return null;
      lines.push({ ref, ...(condition ? { condition: condition as string } : {}), quantity });
    }
    result[key] = { ...(name ? { name: name as string } : {}), ...(companion ? { companion: companion as string } : {}), items: lines };
  }
  return result;
}
