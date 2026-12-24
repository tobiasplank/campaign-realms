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
 * What is secret has counters of its own (`secrets`), one for the part and one
 * for each door of a room: when one DM makes a part secret while another moves
 * it, both changes stay. With equal counters secret wins.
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

/** Whether a part or an opening of it is secret; missing means it never was */
export interface SecretMark {
  /** Id of the part or of the opening */
  of: string;
  /** Counter of this mark alone, from 1 */
  step: number;
  on: boolean;
}

/** Marks of removed openings stay, so that undoing can't bring back an older state. A room gets there only on purpose. */
export const MARKS_MAX = 200;

interface Stamp {
  id: string;
  /** Counter of this part, from 1 */
  step: number;
  /** Random id of the open editor that made the change (`newWriter`) */
  writer: string;
  /** Sorted by `of`; the marks `secret` in `part` always say the same */
  secrets?: SecretMark[];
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

function parseMarks(value: unknown): SecretMark[] | null {
  // Two editors that both filled a room come to twice the limit
  if (!Array.isArray(value) || value.length < 1 || value.length > 2 * MARKS_MAX) return null;
  const marks: SecretMark[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['of', 'step', 'on']);
    if (!raw || !isUuid(raw.of) || !isInt(raw.step, 1, STEP_MAX) || typeof raw.on !== 'boolean') return null;
    const of = raw.of.toLowerCase();
    if (marks.some((mark) => mark.of === of)) return null;
    marks.push({ of, step: raw.step, on: raw.on });
  }
  return sorted(marks);
}

const sorted = (marks: SecretMark[]): SecretMark[] => marks.sort((a, b) => (a.of < b.of ? -1 : 1));

/** The part without its marks, or with those of `secrets` */
function marked(part: DrawingPart, secrets: readonly SecretMark[] = []): DrawingPart {
  if (part.kind === 'place') return part;
  const on = new Set(secrets.flatMap((mark) => (mark.on ? [mark.of] : [])));
  const mark = <T extends { id: string; secret?: true }>(value: T): T => {
    const open = { ...value };
    delete open.secret;
    return on.has(open.id) ? { ...open, secret: true as const } : open;
  };
  return part.kind === 'room' ? { ...mark(part), openings: part.openings.map(mark) } : mark(part);
}

const entryOf = (stamp: { id: string; step: number; writer: string }, part: DrawingPart | null, secrets: SecretMark[]): DrawingEntry => ({
  ...stamp,
  ...(secrets.length > 0 ? { secrets } : {}),
  part: part && marked(part, secrets),
});

export function parseEntry(value: unknown): DrawingEntry | null {
  const raw = objectWith(value, ['id', 'step', 'writer', 'secrets', 'part']);
  if (!raw || !isUuid(raw.id) || !isInt(raw.step, 1, STEP_MAX) || !isWriter(raw.writer)) return null;
  const stamp = { id: raw.id.toLowerCase(), step: raw.step, writer: raw.writer };
  const secrets = raw.secrets === undefined ? [] : parseMarks(raw.secrets);
  if (!secrets) return null;
  if (raw.part === null) return entryOf(stamp, null, secrets);
  const part = parsePart(raw.part);
  if (!part || part.id !== stamp.id) return null;
  const entry = entryOf(stamp, part, secrets);
  // A part that says something else than its counters is broken
  return stable(entry.part) === stable(part) ? entry : null;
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

/** True when the part of `next` replaces the one of `current`. A total order: of two different states exactly one replaces the other. */
function replaces(next: DrawingEntry, current: DrawingEntry): boolean {
  if (next.step !== current.step) return next.step > current.step;
  if ((next.part === null) !== (current.part === null)) return next.part !== null;
  if (next.writer !== current.writer) return next.writer > current.writer;
  // Only broken or forged data gets here with two contents; every browser still has to pick the same one
  return next.part !== null && current.part !== null && stable(marked(next.part)) > stable(marked(current.part));
}

const markReplaces = (next: SecretMark, current: SecretMark | undefined): boolean => !current || next.step > current.step || (next.step === current.step && next.on && !current.on);

/** Both states of one part put together; `current` itself when it knows everything already */
export function joinEntries(current: DrawingEntry, next: DrawingEntry): DrawingEntry {
  const marks = new Map(current.secrets?.map((mark) => [mark.of, mark]));
  const newer = (next.secrets ?? []).filter((mark) => markReplaces(mark, marks.get(mark.of)));
  const winner = replaces(next, current) ? next : current;
  if (winner === current && newer.length === 0) return current;
  for (const mark of newer) marks.set(mark.of, mark);
  return entryOf({ id: winner.id, step: winner.step, writer: winner.writer }, winner.part, sorted([...marks.values()]));
}

/** Takes over what is newer. `changed` names the parts whose state is another one now. */
export function mergeEntries(drawing: Drawing, incoming: Iterable<DrawingEntry>): { drawing: Drawing; changed: string[] } {
  const next = new Map(drawing);
  const changed = new Set<string>();
  for (const entry of incoming) {
    const current = next.get(entry.id);
    const joined = current ? joinEntries(current, entry) : entry;
    if (joined === current) continue;
    next.set(entry.id, joined);
    changed.add(entry.id);
  }
  return changed.size > 0 ? { drawing: next, changed: [...changed] } : { drawing, changed: [] };
}

const nextStep = (current: DrawingEntry | undefined): number => {
  const step = (current?.step ?? 0) + 1;
  if (step > STEP_MAX) throw new RangeError('drawing step');
  return step;
};

/**
 * Adds a part or changes it; the part is rounded and checked like one that was
 * received. Undoing is a change like any other: it never goes back to an older
 * counter. A change of `secret` alone leaves the counter of the part as it is,
 * so it can't undo what somebody else does to the part meanwhile.
 */
export function setPart(drawing: Drawing, value: DrawingPart, writer: string): DrawingEntry {
  const part = parsePart(value);
  if (!part) throw new TypeError('drawing part');
  const current = drawing.get(part.id);
  const marks = new Map(current?.secrets?.map((mark) => [mark.of, mark]));
  for (const { id, secret } of part.kind === 'room' ? [part, ...part.openings] : [part]) {
    const mark = marks.get(id);
    if ((mark?.on ?? false) === (secret ?? false)) continue;
    if (mark && mark.step >= STEP_MAX) throw new RangeError('drawing step');
    marks.set(id, { of: id, step: (mark?.step ?? 0) + 1, on: secret ?? false });
  }
  if (marks.size > Math.max(MARKS_MAX, current?.secrets?.length ?? 0)) throw new RangeError('drawing marks');
  const same = current?.part && stable(marked(current.part)) === stable(marked(part));
  return entryOf(same ? { id: part.id, step: current.step, writer: current.writer } : { id: part.id, step: nextStep(current), writer }, part, sorted([...marks.values()]));
}

/** Deletes a part; null when it is gone already */
export function removePart(drawing: Drawing, id: string, writer: string): DrawingEntry | null {
  const current = drawing.get(id);
  return current?.part ? entryOf({ id, step: nextStep(current), writer }, null, current.secrets ?? []) : null;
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
