/**
 * What this editor knows of the fields of a part, against what others do
 * meanwhile (plan 20261227_plan_map_drawing_together.md, section 3). merge.ts
 * lets one state of a part win as a whole. Every editor therefore puts it
 * together with its own state field by field, and where the winner lacks
 * something later that makes a new change, which then wins everywhere. Not
 * only whoever made that change does so: a late packet may win over a state
 * others have long stored.
 *
 * For each field the last change counts: the counter the part got with it,
 * then the editor. The counters of a part only rise with what one knows of
 * it, so whoever changes a field after seeing it always wins. They go along
 * on the live channel and are never stored. Of a field that was only loaded
 * nobody knows more than that it is not younger than the state it came with;
 * it gives way when it says what the field was here before. When everybody
 * who knew more is gone or cut off for long, the later state wins it.
 */
import { pickedFields, textsOf } from './fields';
import { joinEntries, setPart, type DrawingEntry } from './merge';

interface FieldStamp {
  step: number;
  writer: string;
}

/** What is known of the fields of a part, by name (`textsOf`) */
export interface FieldStamps {
  /** Every other field is as old as this counter of the part at most */
  loaded: number;
  set: ReadonlyMap<string, FieldStamp>;
}

interface Tracked extends FieldStamps {
  /** What fields said before, since the part was stored last */
  past: ReadonlyMap<string, readonly string[]>;
  /** Changed here and not stored */
  own: ReadonlySet<string>;
}

export interface Pending {
  /** A change made here; `before` as it stood */
  made: (before: DrawingEntry | undefined, after: DrawingEntry) => void;
  /** A state from somewhere else, with `stamps` from the live channel: what stands now. `carried`: that is a new change, to be stored and sent. */
  arrived: (current: DrawingEntry | undefined, next: DrawingEntry, stamps?: FieldStamps) => { entry: DrawingEntry; carried: boolean };
  /** This state of a part is stored */
  stored: (state: DrawingEntry) => void;
  stampsOf: (entry: DrawingEntry) => FieldStamps;
}

const isSame = (one: DrawingEntry, other: DrawingEntry) => one.step === other.step && one.writer === other.writer;
const isLater = (one: FieldStamp, other: FieldStamp) => one.step > other.step || (one.step === other.step && one.writer > other.writer);

/** `writer`: who the changes are by that put states together */
export function trackPending(writer: string): Pending {
  const parts = new Map<string, Tracked>();
  const fresh = (loaded: number): Tracked => ({ loaded, set: new Map(), past: new Map(), own: new Set() });
  const trackedOf = ({ id, step }: DrawingEntry): Tracked => parts.get(id) ?? fresh(step);

  /** The fields that say something else now, and their old texts added to `past` */
  const compared = (before: DrawingEntry, after: DrawingEntry, { past }: Tracked) => {
    const [old, now] = [textsOf(before.part), textsOf(after.part)];
    const changed = [...new Set([...old.keys(), ...now.keys()])].filter((name) => old.get(name) !== now.get(name));
    return { changed, past: new Map([...past, ...changed.map((name) => [name, [...(past.get(name) ?? []), old.get(name) ?? '']] as const)]) };
  };

  return {
    made: (before, after) => {
      const { id, step, writer: by } = after;
      // Only hidden or shown, which has counters of its own
      if (before && isSame(before, after)) return;
      if (!before?.part || !after.part) return void parts.set(id, fresh(step));
      const tracked = trackedOf(before);
      const { changed, past } = compared(before, after, tracked);
      parts.set(id, { ...tracked, past, set: new Map([...tracked.set, ...changed.map((name) => [name, { step, writer: by }] as const)]), own: new Set([...tracked.own, ...changed]) });
    },
    arrived: (current, next, stamps) => {
      const { id } = next;
      const as = stamps ?? { loaded: next.step, set: new Map<string, FieldStamp>() };
      if (!current) {
        parts.set(id, { ...fresh(as.loaded), set: as.set });
        return { entry: next, carried: false };
      }
      const entry = joinEntries(current, next);
      if (isSame(current, next)) return { entry, carried: false };
      const wins = isSame(entry, next);
      const tracked = trackedOf(current);
      if (!current.part || !next.part) {
        if (wins) parts.set(id, { ...fresh(as.loaded), set: as.set });
        return { entry, carried: false };
      }
      const [here, there] = [textsOf(current.part), textsOf(next.part)];
      const theirs = new Set<string>();
      /** Kept against a state that says nothing of when: from now on it is clear that this came later */
      const kept = new Set<string>();
      const set = new Map(tracked.set);
      for (const name of new Set([...here.keys(), ...there.keys()])) {
        const [mine, other] = [tracked.set.get(name), as.set.get(name)];
        const text = there.get(name) ?? '';
        if ((here.get(name) ?? '') === text) {
          if (other && (!mine || isLater(other, mine))) set.set(name, other);
          continue;
        }
        const gives = mine && other ? isLater(other, mine) : mine ? !tracked.past.get(name)?.includes(text) && as.loaded > mine.step : (other?.step ?? as.loaded) > tracked.loaded;
        if (!gives) {
          if (!other && tracked.own.has(name)) kept.add(name);
          continue;
        }
        theirs.add(name);
        if (other) set.set(name, other);
        else set.delete(name);
      }
      const part = pickedFields(current.part, next.part, theirs);
      if (!part) {
        if (wins) parts.set(id, { ...fresh(as.loaded), set: as.set });
        return { entry, carried: false };
      }
      const carry = setPart(new Map([[id, entry]]), part, writer);
      const carried = !isSame(carry, entry);
      if (carried) for (const name of kept) set.set(name, { step: carry.step, writer: carry.writer });
      parts.set(id, { ...tracked, loaded: Math.max(tracked.loaded, as.loaded), set, past: compared(current, carry, tracked).past, own: new Set([...tracked.own].filter((name) => !theirs.has(name))) });
      // Without a change `carry` is only a copy: nothing anybody would have to store
      return { entry: carried ? carry : entry, carried };
    },
    stored: (state) => {
      const tracked = parts.get(state.id);
      if (!tracked) return;
      const own = new Set([...tracked.own].filter((name) => (tracked.set.get(name)?.step ?? 0) > state.step));
      parts.set(state.id, { ...tracked, own, past: own.size > 0 ? tracked.past : new Map() });
    },
    stampsOf: trackedOf,
  };
}
