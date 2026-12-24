/**
 * Several DM roles and the assistant in one drawing (plan
 * 20261224_plan_map_drawing.md, section 5): one rule for the live channel,
 * for saving after a conflict and for the assistant.
 *
 * Every part carries a counter that rises by one with each change. Never the
 * time: clocks of devices are wrong. The higher counter wins; with equal
 * counters a part that is there beats a deleted one, then the writer's id
 * decides. This orders any two states of a part the same way everywhere, so
 * it doesn't matter in which order, how often or by which way changes arrive:
 * every browser ends with the same drawing.
 *
 * Known limit: the counter doesn't tell who saw what. Someone who changed a
 * part several times without a connection and then deleted it wins against a
 * single change made elsewhere meanwhile. Holding parts and the live channel
 * keep that rare; more would need a counter per writer in every part.
 */
import { isInt, isUuid, objectWith } from '../../validate';
import { DRAWING_LIMITS, parsePart, type DrawingPart } from './parts';

/** Far above what anyone changes by hand, and exact in every browser */
export const STEP_MAX = 1_000_000_000;

interface Stamp {
  id: string;
  /** Counter of this part, from 1 */
  step: number;
  /** Random id of the open editor that made the change (`newWriter`) */
  writer: string;
}

/** A part as it stands, or the mark a deleted one leaves, so that older states of it can't bring it back */
export type DrawingEntry = (Stamp & { part: DrawingPart }) | (Stamp & { part: null });

/** Entries by part id */
export type Drawing = ReadonlyMap<string, DrawingEntry>;

const WRITER = /^[0-9a-f]{16}$/;
export const isWriter = (value: unknown): value is string => typeof value === 'string' && WRITER.test(value);

/** Id of an editor for as long as it is open; a new one each time, so no two states ever get the same stamp */
export function newWriter(random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  return Array.from(random(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function parseEntry(value: unknown): DrawingEntry | null {
  const raw = objectWith(value, ['id', 'step', 'writer', 'part']);
  if (!raw || !isUuid(raw.id) || !isInt(raw.step, 1, STEP_MAX) || !isWriter(raw.writer)) return null;
  const stamp = { id: raw.id.toLowerCase(), step: raw.step, writer: raw.writer };
  if (raw.part === null) return { ...stamp, part: null };
  const part = parsePart(raw.part);
  return part && part.id === stamp.id ? { ...stamp, part } : null;
}

/** A list of entries without two of the same part, or null */
export function parseEntries(value: unknown): DrawingEntry[] | null {
  // Marks of deleted parts stand beside the parts until they are cleared
  if (!Array.isArray(value) || value.length > 2 * DRAWING_LIMITS.parts) return null;
  const seen = new Set<string>();
  const entries: DrawingEntry[] = [];
  for (const one of value) {
    const entry = parseEntry(one);
    if (!entry || seen.has(entry.id)) return null;
    seen.add(entry.id);
    entries.push(entry);
  }
  return entries;
}

/** The same text for the same content, whatever the order of the fields */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? '';
  return `{${Object.entries(value)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, field]) => `${JSON.stringify(key)}:${stable(field)}`)
    .join(',')}}`;
}

/** True when `next` replaces `current`. A total order: of two different states exactly one replaces the other. */
export function replaces(next: DrawingEntry, current: DrawingEntry): boolean {
  if (next.step !== current.step) return next.step > current.step;
  if ((next.part === null) !== (current.part === null)) return next.part !== null;
  if (next.writer !== current.writer) return next.writer > current.writer;
  // Only broken or forged data gets here with two contents; every browser still has to pick the same one
  return next.part !== null && stable(next.part) > stable(current.part);
}

/** Takes over what is newer. `changed` names the parts whose state is another one now. */
export function mergeEntries(drawing: Drawing, incoming: Iterable<DrawingEntry>): { drawing: Drawing; changed: string[] } {
  const next = new Map(drawing);
  const changed = new Set<string>();
  for (const entry of incoming) {
    const current = next.get(entry.id);
    if (current && !replaces(entry, current)) continue;
    next.set(entry.id, entry);
    changed.add(entry.id);
  }
  return changed.size > 0 ? { drawing: next, changed: [...changed] } : { drawing, changed: [] };
}

const nextStep = (current: DrawingEntry | undefined): number => {
  const step = (current?.step ?? 0) + 1;
  if (step > STEP_MAX) throw new RangeError('drawing step');
  return step;
};

/** Adds a part or changes it. Undoing is a change like any other: it never goes back to an older counter. */
export const setPart = (drawing: Drawing, part: DrawingPart, writer: string): DrawingEntry => ({ id: part.id, step: nextStep(drawing.get(part.id)), writer, part });

/** Deletes a part; null when it is gone already */
export function removePart(drawing: Drawing, id: string, writer: string): DrawingEntry | null {
  const current = drawing.get(id);
  return current?.part ? { id, step: nextStep(current), writer, part: null } : null;
}

export const partsOf = (drawing: Drawing): DrawingPart[] => [...drawing.values()].flatMap((entry) => entry.part ?? []);

/** True when parts were added past the limit. A drawing that two DMs filled at once can pass it and can still be changed. */
export const tooManyParts = (before: Drawing, after: Drawing): boolean => {
  const count = partsOf(after).length;
  return count > DRAWING_LIMITS.parts && count > partsOf(before).length;
};

/**
 * The drawing without the marks of deleted parts. Only for a browser that is
 * alone in it and has stored everything: a device that still holds an older
 * state would otherwise bring the parts back.
 */
export const withoutMarks = (drawing: Drawing): Drawing => new Map([...drawing].filter(([, entry]) => entry.part !== null));
