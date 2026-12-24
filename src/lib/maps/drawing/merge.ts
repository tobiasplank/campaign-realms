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
 * What is secret has counters of its own (`secrets`), for the part and for
 * each door of a room: when one DM makes a part secret while another moves
 * it, both changes stay. Every editor counts how often it hid something, and
 * showing it notes how many of these it has seen. So showing takes back only
 * what one saw, and hiding always wins against showing at the same time.
 * Only `setSecret` changes it: a part that is moved, edited in a dialog or
 * restored may carry an old `secret`, which says nothing.
 *
 * Known limit: the counter doesn't tell who saw what. Someone who changed a
 * part several times without a connection and then deleted it wins against a
 * single change made elsewhere meanwhile. Holding parts and the live channel
 * keep that rare; more would need a counter per writer in every part. For
 * the same reason a change of a stroke made while someone else rubs something
 * out of it can bring that back: the part of one of them wins as a whole.
 */
import { isInt, isUuid, objectWith } from '../../validate';
import { DRAWING_LIMITS, parsePart, type DrawingPart } from './parts';

/** Far above what anyone changes by hand, and exact in every browser */
export const STEP_MAX = 1_000_000_000;

/** What one editor did with a mark */
interface Hiding {
  writer: string;
  /** How often it hid the thing, from 1 */
  hidden: number;
  /** How many of these somebody who showed it had seen */
  shown: number;
}

/** Whether a part or an opening of it is secret; missing means it never was */
export interface SecretMark {
  /** Id of the part or of the opening */
  of: string;
  /** By writer; the thing is secret while one of them is not taken back */
  by: Hiding[];
}

/** Marks of removed openings stay, so that undoing can't bring back an older state. A room gets there only on purpose. */
export const MARKS_MAX = 200;
/** Editors that ever hid one thing; `withoutMarks` clears them */
export const HIDINGS_MAX = 200;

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

function parseHidings(value: unknown): Hiding[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 2 * HIDINGS_MAX) return null;
  const by: Hiding[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['writer', 'hidden', 'shown']);
    if (!raw || !isWriter(raw.writer) || !isInt(raw.hidden, 1, STEP_MAX) || !isInt(raw.shown, 0, raw.hidden)) return null;
    if (by.some(({ writer }) => writer === raw.writer)) return null;
    by.push({ writer: raw.writer, hidden: raw.hidden, shown: raw.shown });
  }
  return byWriter(by);
}

function parseMarks(value: unknown): SecretMark[] | null {
  // Two editors that both filled a room come to twice the limit
  if (!Array.isArray(value) || value.length < 1 || value.length > 2 * MARKS_MAX) return null;
  const marks: SecretMark[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['of', 'by']);
    const by = parseHidings(raw?.by);
    if (!raw || !isUuid(raw.of) || !by) return null;
    const of = raw.of.toLowerCase();
    if (marks.some((mark) => mark.of === of)) return null;
    marks.push({ of, by });
  }
  return sorted(marks);
}

const sorted = (marks: SecretMark[]): SecretMark[] => marks.sort((a, b) => (a.of < b.of ? -1 : 1));
const byWriter = (by: Hiding[]): Hiding[] => by.sort((a, b) => (a.writer < b.writer ? -1 : 1));
const isOn = (mark: SecretMark): boolean => mark.by.some(({ hidden, shown }) => hidden > shown);

/** The part without its marks, or with those of `secrets` */
function marked(part: DrawingPart, secrets: readonly SecretMark[] = []): DrawingPart {
  if (part.kind === 'place') return part;
  const on = new Set(secrets.flatMap((mark) => (isOn(mark) ? [mark.of] : [])));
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

/** Everything both know about a mark; `current` itself when it knows all of it */
function joinMarks(current: SecretMark, next: SecretMark): SecretMark {
  const by = new Map(current.by.map((hiding) => [hiding.writer, hiding]));
  let same = true;
  for (const hiding of next.by) {
    const known = by.get(hiding.writer);
    if (known && known.hidden >= hiding.hidden && known.shown >= hiding.shown) continue;
    same = false;
    by.set(hiding.writer, { writer: hiding.writer, hidden: Math.max(known?.hidden ?? 0, hiding.hidden), shown: Math.max(known?.shown ?? 0, hiding.shown) });
  }
  return same ? current : { of: current.of, by: byWriter([...by.values()]) };
}

/** Both states of one part put together; `current` itself when it knows everything already */
export function joinEntries(current: DrawingEntry, next: DrawingEntry): DrawingEntry {
  const marks = new Map(current.secrets?.map((mark) => [mark.of, mark]));
  let same = true;
  for (const mark of next.secrets ?? []) {
    const known = marks.get(mark.of);
    const joined = known ? joinMarks(known, mark) : mark;
    if (joined === known) continue;
    same = false;
    marks.set(mark.of, joined);
  }
  const winner = replaces(next, current) ? next : current;
  if (winner === current && same) return current;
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

function hide(mark: SecretMark | undefined, of: string, writer: string): SecretMark {
  const by = mark?.by ?? [];
  const own = by.find((hiding) => hiding.writer === writer);
  if (own && own.hidden >= STEP_MAX) throw new RangeError('drawing step');
  if (!own && by.length >= HIDINGS_MAX) throw new RangeError('drawing marks');
  return { of, by: byWriter([...by.filter((hiding) => hiding !== own), { writer, hidden: (own?.hidden ?? 0) + 1, shown: own?.shown ?? 0 }]) };
}

const thingsOf = (part: DrawingPart | null | undefined): { id: string; secret?: true }[] => (part ? [part, ...(part.kind === 'room' ? part.openings : [])] : []);

function checkedMarks(marks: ReadonlyMap<string, SecretMark>, current: DrawingEntry | undefined): SecretMark[] {
  if (marks.size > Math.max(MARKS_MAX, current?.secrets?.length ?? 0)) throw new RangeError('drawing marks');
  return sorted([...marks.values()]);
}

/**
 * Adds a part or changes it; the part is rounded and checked like one that was
 * received. Undoing is a change like any other: it never goes back to an older
 * counter. `secret` counts only for what is new, a part or an opening; for
 * everything known it stays as it is, whatever `value` says (`setSecret`).
 */
export function setPart(drawing: Drawing, value: DrawingPart, writer: string): DrawingEntry {
  const part = parsePart(value);
  if (!part) throw new TypeError('drawing part');
  const current = drawing.get(part.id);
  const marks = new Map(current?.secrets?.map((mark) => [mark.of, mark]));
  const known = new Set(thingsOf(current?.part).map(({ id }) => id));
  for (const { id, secret } of thingsOf(part)) if (secret && !known.has(id) && !marks.has(id)) marks.set(id, hide(undefined, id, writer));
  const secrets = checkedMarks(marks, current);
  const same = current?.part && stable(marked(current.part)) === stable(marked(part));
  return entryOf(same ? { id: part.id, step: current.step, writer: current.writer } : { id: part.id, step: nextStep(current), writer }, part, secrets);
}

/**
 * Hides a part or one of its openings from players, or shows it again. The
 * counter of the part stays, so this can't undo what somebody else does to it
 * meanwhile. Null when nothing changes.
 */
export function setSecret(drawing: Drawing, partId: string, of: string, on: boolean, writer: string): DrawingEntry | null {
  const current = drawing.get(partId);
  if (!current?.part || current.part.kind === 'place') return null;
  const thing = thingsOf(current.part).find(({ id }) => id === of);
  if (!thing || (thing.secret ?? false) === on) return null;
  const marks = new Map(current.secrets?.map((mark) => [mark.of, mark]));
  const mark = marks.get(of);
  if (on) marks.set(of, hide(mark, of, writer));
  else if (mark) marks.set(of, { of, by: mark.by.map((hiding) => ({ ...hiding, shown: hiding.hidden })) });
  return entryOf({ id: current.id, step: current.step, writer: current.writer }, current.part, checkedMarks(marks, current));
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
 * The drawing without the marks of deleted parts and of what is not secret
 * any more. Only for a browser that is alone in it and has stored everything:
 * a device that still holds an older state would otherwise bring them back.
 */
export function withoutMarks(drawing: Drawing): Drawing {
  const left = new Map<string, DrawingEntry>();
  for (const [id, { step, writer, part, secrets = [] }] of drawing) {
    if (!part) continue;
    const things = new Set(thingsOf(part).map((thing) => thing.id));
    left.set(id, entryOf({ id, step, writer }, part, secrets.filter((mark) => things.has(mark.of) && isOn(mark)).map(({ of, by }) => ({ of, by: by.filter(({ hidden, shown }) => hidden > shown) }))));
  }
  return left;
}
