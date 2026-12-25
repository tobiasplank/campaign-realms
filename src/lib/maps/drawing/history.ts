/**
 * Undo in the editor of drawn maps (plan 20261224_plan_map_drawing.md, step
 * 6). Everyone takes back only their own steps. Taking back is a new change
 * like any other, never an older state: the counters go on, so it wins
 * against what it takes back on every device.
 *
 * Two things stay as others left them: a part somebody else changed since,
 * and what is `secret` unless the step itself changed it. Otherwise taking
 * back a move would show what another DM hid meanwhile.
 */
import { removePart, setPart, setSecret, type Drawing, type DrawingEntry } from './merge';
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

/** The part as text without its marks */
const bare = (part: DrawingPart | null): string => JSON.stringify(part, (key, value: unknown) => (key === 'secret' ? undefined : value));

/** Goes one step back or forward; `entries` are the changes to take over, empty when others changed all of it since */
export function turned(history: History, way: 'undo' | 'redo', drawing: Drawing, writer: string): { history: History; entries: DrawingEntry[] } | null {
  const step = (way === 'undo' ? history.done : history.undone).at(-1);
  if (!step) return null;
  const entries = [...step].flatMap(([id, { before, after }]): DrawingEntry[] => {
    const now = drawing.get(id);
    if (!now) return [];
    const [from, to] = way === 'undo' ? [after, before] : [before, after];
    let entry: DrawingEntry | null = null;
    if (now.writer === writer && bare(from) !== bare(to)) {
      entry = to ? setPart(drawing, to, writer) : removePart(drawing, id, writer);
    }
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
