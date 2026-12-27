/**
 * Strokes of the fog tools on their way to the server (plan
 * 20261225_plan_map_fog.md, section 7). A stroke is a change on top of what
 * is stored: when another DM was faster, the newest fog is loaded and the
 * stroke done again on it. What a stroke uncovers is stored in steps; each
 * is complete. Knows neither keys nor pictures: `parts` do the work.
 */
import type { FogMask } from './mask';
import { sameCells } from './state';

/** Group (`p:<party>` or `c:<character>`) and what DM roles want it to see */
export interface KeptFog {
  group: string;
  wanted: FogMask;
  /** Players don't have all of it yet */
  behind: boolean;
}

export interface KeeperParts<F extends KeptFog> {
  /** The newest stored fogs of the map */
  load: () => Promise<readonly F[]>;
  /** Stores the next step for all these groups together or for none; answers their fogs as stored */
  step: (changes: readonly { group: string; before: F | null; wanted: FogMask }[]) => Promise<readonly F[]>;
  /** The mask of a group without a fog */
  covered: () => FogMask;
  /** Whether loading anew and doing the strokes again can help */
  isConflict: (err: unknown) => boolean;
  onChange: () => void;
}

type Change = (mask: FogMask, group: string) => FogMask;
interface Stroke {
  groups: readonly string[];
  change: Change;
}

export type KeeperState = 'idle' | 'saving' | 'failed';

export interface FogKeeper<F extends KeptFog> {
  state: () => KeeperState;
  /** Strokes that are not stored yet; without any, `failed` means that players don't have everything uncovered so far */
  pending: () => boolean;
  /** Why saving stopped */
  problem: () => unknown;
  fogs: () => readonly F[];
  /** What DM roles want, with the strokes that are not stored yet */
  wanted: (group: string) => FogMask;
  stroke: (groups: readonly string[], change: Change) => void;
  canUndo: () => boolean;
  undo: () => void;
  /** Tries again after `failed` */
  retry: () => void;
  /** Lets go of the strokes that could not be stored */
  discard: () => void;
  /** Goes on with what another browser began, or makes views anew for a new picture */
  goOn: () => void;
  /** Another browser changed something */
  reload: () => Promise<void>;
  /** The page is left: strokes that wait are still stored, the rest of their steps comes when the fog is opened again */
  close: () => void;
}

const TRIES_MAX = 5;
const UNDO_MAX = 50;

/** Gives cells their old value back and leaves all others as they are now */
function backTo(cells: ReadonlyMap<string, { at: Uint32Array; value: 0 | 1 }[]>): Change {
  return (mask, group) => {
    const open = mask.open.slice();
    for (const { at, value } of cells.get(group) ?? []) for (const index of at) if (index < open.length) open[index] = value;
    return { ...mask, open };
  };
}

export function openKeeper<F extends KeptFog>(first: readonly F[], parts: KeeperParts<F>): FogKeeper<F> {
  let stored = new Map(first.map((fog) => [fog.group, fog]));
  let waiting: Stroke[] = [];
  /** `back` takes `of` back, and covers again where that `opened` something */
  let past: { back: Stroke; of: Stroke; opened: boolean }[] = [];
  let state: KeeperState = 'idle';
  let problem: unknown = null;
  let closed = false;
  /** Groups whose steps this browser carries on until they are done */
  const mine = new Set<string>();

  const tell = () => {
    if (!closed) parts.onChange();
  };
  const storedMask = (group: string): FogMask => stored.get(group)?.wanted ?? parts.covered();
  const apply = (group: string, strokes: readonly Stroke[]): FogMask => strokes.reduce((mask, stroke) => (stroke.groups.includes(group) ? stroke.change(mask, group) : mask), storedMask(group));
  const load = async () => void (stored = new Map((await parts.load()).map((fog) => [fog.group, fog])));

  const run = async (): Promise<void> => {
    if (state === 'saving' || closed) return;
    state = 'saving';
    problem = null;
    tell();
    let tries = 0;
    for (;;) {
      // Strokes drawn from here on wait for the next step
      const strokes = [...waiting];
      const groups = new Set(strokes.flatMap((stroke) => stroke.groups));
      for (const group of mine) if (stored.get(group)?.behind) groups.add(group);
      const changes = [...groups].flatMap((group) => {
        const before = stored.get(group) ?? null;
        const wanted = apply(group, strokes);
        return before?.behind || !sameCells(wanted, storedMask(group)) ? [{ group, before, wanted }] : [];
      });
      try {
        if (changes.length > 0) for (const fog of await parts.step(changes)) stored.set(fog.group, fog);
        for (const { group } of changes) mine.add(group);
        waiting = waiting.slice(strokes.length);
        tries = 0;
      } catch (err) {
        tries += 1;
        if (closed) return;
        problem = err;
        if (!parts.isConflict(err) || tries >= TRIES_MAX) break;
        try {
          await load();
          continue;
        } catch (failure) {
          problem = failure;
          break;
        }
      }
      if (closed && waiting.length === 0) return;
      if (waiting.length === 0 && ![...mine].some((group) => stored.get(group)?.behind)) {
        mine.clear();
        problem = null;
        state = 'idle';
        return tell();
      }
      tell();
    }
    state = 'failed';
    tell();
  };

  /** Covering never waits until somebody decides about what failed before */
  const add = (stroke: Stroke, covers: boolean) => {
    const idle = state !== 'failed' || waiting.length === 0;
    waiting.push(stroke);
    tell();
    if (idle || covers) void run();
  };

  return {
    state: () => state,
    pending: () => waiting.length > 0,
    problem: () => problem,
    fogs: () => [...stored.values()],
    wanted: (group) => apply(group, waiting),
    stroke: (groups, change) => {
      let [opens, covers] = [false, false];
      const cells = new Map<string, { at: Uint32Array; value: 0 | 1 }[]>();
      for (const group of groups) {
        const before = apply(group, waiting);
        const after = change(before, group);
        const [opened, shut]: [number[], number[]] = [[], []];
        after.open.forEach((value, index) => value !== before.open[index] && (value ? opened : shut).push(index));
        [opens, covers] = [opens || opened.length > 0, covers || shut.length > 0];
        if (opened.length + shut.length > 0) cells.set(group, [{ at: Uint32Array.from(opened), value: 0 }, { at: Uint32Array.from(shut), value: 1 }]);
      }
      if (cells.size === 0) return;
      const of = { groups: [...cells.keys()], change };
      past = [...past, { back: { groups: of.groups, change: backTo(cells) }, of, opened: opens }].slice(-UNDO_MAX);
      add(of, covers);
    },
    canUndo: () => past.length > 0,
    undo: () => {
      const last = past.pop();
      if (last) add(last.back, last.opened);
    },
    retry: () => void run(),
    discard: () => {
      // Their way back would change what was never stored
      past = past.filter(({ of }) => !waiting.includes(of));
      waiting = [];
      state = 'idle';
      problem = null;
      tell();
    },
    goOn: () => {
      for (const { group, behind } of stored.values()) if (behind) mine.add(group);
      if (mine.size > 0) void run();
    },
    reload: async () => {
      // A running save finds out by itself
      if (state === 'saving') return;
      await load();
      tell();
    },
    close: () => {
      closed = true;
    },
  };
}
