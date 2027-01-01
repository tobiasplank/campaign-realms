/**
 * When each field of a part was changed, so that nobody's change is lost
 * when several change the same part (plan
 * 20261227_plan_map_drawing_together.md, section 3). merge.ts lets one state
 * of a part win as a whole. Every editor therefore puts it together with its
 * own state field by field, and where the winner lacks something later that
 * makes a new change, which then wins everywhere. Not only whoever made that
 * change does so: a late packet may win over a state others have long stored.
 *
 * For each field the last change counts: the counter the part got with it,
 * then the editor. The counters of a part only rise with what one knows of
 * it, so whoever changes a field after seeing it always wins. They go along
 * wherever the part goes, on the live channel and into its piece: a state
 * without them can't be told from an older one that somebody still had.
 */
import { isInt, isUuid, objectWith } from '../../validate';
import { isFieldName, pickedFields, textsOf } from './fields';
import { isWriter, joinEntries, setPart, type DrawingEntry } from './merge';

interface FieldStamp {
  step: number;
  writer: string;
}

/** What is known of the fields of a part, by name (`textsOf`) */
export interface FieldStamps {
  /** Every other field was made with this state of the part, or before */
  made: FieldStamp;
  set: ReadonlyMap<string, FieldStamp>;
}

/** The same as it is sent and stored, for the part `id` */
export interface WrittenStamps {
  id: string;
  step: number;
  writer: string;
  set: { field: string; step: number; writer: string }[];
}

/** Fields of one part with a counter; more than any part has */
const FIELDS_MAX = 200;

/** Null when they say no more than the part does: without them every field was made with it as it is */
export function writtenStamps(entry: DrawingEntry, { made, set }: FieldStamps): WrittenStamps | null {
  if (set.size === 0 && isSame(made, entry)) return null;
  return { id: entry.id, step: made.step, writer: made.writer, set: [...set].slice(-FIELDS_MAX).map(([field, { step: at, writer }]) => ({ field, step: at, writer })) };
}

/** Those of a list of parts. No field can have changed later than the part it belongs to: a higher counter would win against every change that follows. */
export function parseStamps(value: unknown, entries: readonly DrawingEntry[]): WrittenStamps[] | null {
  if (!Array.isArray(value) || value.length > entries.length) return null;
  const steps = new Map(entries.map(({ id, step }) => [id, step]));
  const all: WrittenStamps[] = [];
  for (const one of value) {
    const raw = objectWith(one, ['id', 'step', 'writer', 'set']);
    const id = raw && isUuid(raw.id) ? raw.id.toLowerCase() : null;
    const latest = id === null ? undefined : steps.get(id);
    if (!raw || id === null || latest === undefined || !isInt(raw.step, 1, latest) || !isWriter(raw.writer) || !Array.isArray(raw.set) || raw.set.length > FIELDS_MAX) return null;
    // Each part once
    steps.delete(id);
    const set: WrittenStamps['set'] = [];
    for (const other of raw.set) {
      const mark = objectWith(other, ['field', 'step', 'writer']);
      if (!mark || !isFieldName(mark.field) || !isInt(mark.step, 1, latest) || !isWriter(mark.writer)) return null;
      set.push({ field: mark.field, step: mark.step, writer: mark.writer });
    }
    all.push({ id, step: raw.step, writer: raw.writer, set });
  }
  return all;
}

export const stampsById = (written: readonly WrittenStamps[] = []): Map<string, FieldStamps> =>
  new Map(written.map(({ id, step, writer, set }) => [id, { made: { step, writer }, set: new Map(set.map(({ field, ...stamp }) => [field, stamp])) }]));

export interface Pending {
  /** A change made here; `before` as it stood */
  made: (before: DrawingEntry | undefined, after: DrawingEntry) => void;
  /** A state from somewhere else with its `stamps`: what stands now. `carried`: that is a new change, to be stored and sent. */
  arrived: (current: DrawingEntry | undefined, next: DrawingEntry, stamps?: FieldStamps) => { entry: DrawingEntry; carried: boolean };
  stampsOf: (entry: DrawingEntry) => FieldStamps;
}

const isSame = (one: FieldStamp, other: FieldStamp) => one.step === other.step && one.writer === other.writer;
const isLater = (one: FieldStamp, other: FieldStamp) => one.step > other.step || (one.step === other.step && one.writer > other.writer);

/** `writer`: who the changes are by that put states together */
export function trackPending(writer: string): Pending {
  const parts = new Map<string, FieldStamps>();
  const fresh = ({ step, writer: by }: DrawingEntry): FieldStamps => ({ made: { step, writer: by }, set: new Map() });
  const stampsOf = (entry: DrawingEntry): FieldStamps => parts.get(entry.id) ?? fresh(entry);

  return {
    made: (before, after) => {
      const { id, step, writer: by } = after;
      // Only hidden or shown, which has counters of its own
      if (before && isSame(before, after)) return;
      if (!before?.part || !after.part) return void parts.set(id, fresh(after));
      const { made, set } = stampsOf(before);
      const [old, now] = [textsOf(before.part), textsOf(after.part)];
      const changed = [...new Set([...old.keys(), ...now.keys()])].filter((name) => old.get(name) !== now.get(name));
      parts.set(id, { made, set: new Map([...set, ...changed.map((name) => [name, { step, writer: by }] as const)]) });
    },
    arrived: (current, next, stamps = fresh(next)) => {
      const { id } = next;
      if (!current) {
        parts.set(id, stamps);
        return { entry: next, carried: false };
      }
      const entry = joinEntries(current, next);
      if (isSame(current, next)) return { entry, carried: false };
      const known = stampsOf(current);
      const takenWhole = () => {
        if (isSame(entry, next)) parts.set(id, stamps);
        return { entry, carried: false };
      };
      if (!current.part || !next.part) return takenWhole();
      const [here, there] = [textsOf(current.part), textsOf(next.part)];
      const theirs = new Set<string>();
      const set = new Map(known.set);
      for (const name of new Set([...here.keys(), ...there.keys()])) {
        const other = stamps.set.get(name);
        if (!isLater(other ?? stamps.made, known.set.get(name) ?? known.made)) continue;
        if (here.get(name) !== there.get(name)) theirs.add(name);
        if (other) set.set(name, other);
        else set.delete(name);
      }
      const part = pickedFields(current.part, next.part, theirs);
      if (!part) return takenWhole();
      parts.set(id, { made: isLater(stamps.made, known.made) ? stamps.made : known.made, set });
      const carry = setPart(new Map([[id, entry]]), part, writer);
      // Without a change `carry` is only a copy: nothing anybody would have to store
      return isSame(carry, entry) ? { entry, carried: false } : { entry: carry, carried: true };
    },
    stampsOf,
  };
}
