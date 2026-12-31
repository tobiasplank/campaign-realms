/**
 * Undo in the editor of drawn maps (plan 20261224_plan_map_drawing.md, step
 * 6). Everyone takes back only their own steps. Taking back is a new change
 * like any other, never an older state: the counters go on, so it wins
 * against what it takes back on every device.
 *
 * Only the fields the step itself changed go back, and of these only those
 * that still are as the step left them: whatever somebody changed since
 * stays. The same goes for `secret`, otherwise taking back a move would show
 * what another DM hid meanwhile.
 */
import { mergedPart } from './fields';
import { removePart, setPart, setSecret, stable, type Drawing, type DrawingEntry } from './merge';
import type { DrawingPart } from './parts';

/** The parts of one step before and after it; null where there was none */
export type Step = ReadonlyMap<string, { before: DrawingPart | null; after: DrawingPart | null }>;

export interface History {
  done: readonly Step[];
  undone: readonly Step[];
}

export const NO_HISTORY: History = { done: [], undone: [] };
const STEPS_MAX = 200;

/** Notes a step; what was taken back before can't come back any more */
export function noted({ done }: History, before: Drawing, entries: readonly DrawingEntry[]): History {
  const step: Step = new Map(entries.map(({ id, part }) => [id, { before: before.get(id)?.part ?? null, after: part }]));
  return { done: [...done, step].slice(-STEPS_MAX), undone: [] };
}

const secretsOf = (part: DrawingPart | null): Map<string, boolean> =>
  new Map(part ? [part, ...(part.kind === 'room' ? part.openings : [])].map(({ id, secret }) => [id, secret ?? false]) : []);

/** The part as text without its marks, the doors of a room in any order */
const bare = (part: DrawingPart): string =>
  stable(JSON.parse(JSON.stringify(part.kind === 'room' ? { ...part, openings: [...part.openings].sort((a, b) => (a.id < b.id ? -1 : 1)) } : part, (key, value: unknown) => (key === 'secret' ? undefined : value))));

/** The change of a part from `from` to `to`, made to it as it stands; null when others leave nothing of it to do */
function retraced(drawing: Drawing, { id, writer: last, part: now }: DrawingEntry, from: DrawingPart | null, to: DrawingPart | null, writer: string): DrawingEntry | null {
  // It was there neither before nor after, or somebody else deleted it or brought it back
  if (!from) return to && !now && last === writer ? setPart(drawing, to, writer) : null;
  if (!now) return null;
  // Places also follow the finished map (places.ts), which is no step
  if (!to) return bare(now) === bare(from) || (now.kind === 'place' && last === writer) ? removePart(drawing, id, writer) : null;
  const part = mergedPart(from, to, now, 'theirs');
  return part && bare(part) !== bare(now) ? setPart(drawing, part, writer) : null;
}

/** Goes one step back or forward; `entries` are the changes to take over, empty when others changed all of it since */
export function turned(history: History, way: 'undo' | 'redo', drawing: Drawing, writer: string): { history: History; entries: DrawingEntry[] } | null {
  const step = (way === 'undo' ? history.done : history.undone).at(-1);
  if (!step) return null;
  const entries = [...step].flatMap(([id, { before, after }]): DrawingEntry[] => {
    const now = drawing.get(id);
    if (!now) return [];
    const [from, to] = way === 'undo' ? [after, before] : [before, after];
    let entry = retraced(drawing, now, from, to, writer);
    // Only what the step itself hid or showed, and only while nobody changed it since
    const old = secretsOf(from);
    for (const [of, secret] of secretsOf(to)) {
      if (!old.has(of) || old.get(of) === secret || secretsOf(entry ? entry.part : now.part).get(of) === secret) continue;
      entry = setSecret(new Map([[id, entry ?? now]]), id, of, secret, writer) ?? entry;
    }
    return entry ? [entry] : [];
  });
  const { done, undone } = history;
  return { history: way === 'undo' ? { done: done.slice(0, -1), undone: [...undone, step] } : { done: [...done, step], undone: undone.slice(0, -1) }, entries };
}
