/**
 * An open drawing and how it is saved (plan 20261224_plan_map_drawing.md,
 * section 3). By itself 5 seconds after the last change, at the latest 30
 * after the first, and only pieces that changed. When someone else saved
 * first, their pieces are loaded and merged by the rule of merge.ts, then it
 * goes on. Unsaved changes stay in memory and are never written to the
 * device; the page asks `unsaved` before it lets someone leave.
 *
 * One request at a time, so numbers and revisions of the pieces always
 * belong to the state they were made from.
 */
import { DrawingDamagedError, DrawingRequestError, type LoadedPiece, type PieceStore } from './client';
import { joinEntries, mergeEntries, type Drawing, type DrawingEntry } from './merge';
import { DrawingFullError, NO_PIECES, packChanges, roomLeft, type Pieces, type RoomLeft } from './pieces';
import { joinSettings, type StampedSettings } from './settings';

export const SAVE_AFTER_MS = 5000;
export const SAVE_AT_LATEST_MS = 30_000;
const RETRY_WAITS_MS = [5000, 10_000, 20_000, 40_000, 60_000] as const;
/** Others who save in the same moment; more in a row means something else is wrong */
const CONFLICTS_MAX = 5;

/**
 * Why nothing is saved at the moment. `waiting`: it is tried again by itself,
 * also after someone has signed in again.
 * `full` and `quota`: the next change tries again. `stopped`: no right any
 * more, the drawing is gone, or it can't be read; nothing is tried again.
 */
export type SaveProblem = 'waiting' | 'full' | 'quota' | 'stopped';

export interface OpenDrawing {
  drawing: Drawing;
  settings: StampedSettings | null;
}

export interface SaveState {
  /** A request runs; shown only when it takes long ([UI-6]) */
  saving: boolean;
  unsaved: boolean;
  problem: SaveProblem | null;
  /** The server's text for the problem, or empty */
  message: string;
  room: RoomLeft;
}

/**
 * What the editor says about it in one word. `saved` only when really nothing
 * is open: `begun` is what the saver doesn't know yet, a line being drawn or a
 * name being typed. Stopped, not even what was stored has to be there still.
 */
export function saveMark({ unsaved, problem }: Pick<SaveState, 'unsaved' | 'problem'>, begun: boolean): 'saved' | 'unsaved' | 'stopped' {
  if (problem === 'stopped') return 'stopped';
  return unsaved || begun || problem !== null ? 'unsaved' : 'saved';
}

export interface DrawingSaver {
  current: () => OpenDrawing;
  state: () => SaveState;
  /** Takes over changes made here, from `setPart` and its kin */
  change: (entries: Iterable<DrawingEntry>, settings?: StampedSettings) => void;
  /** Loads what others saved, e.g. after a signal */
  refresh: () => Promise<void>;
  /** Saves at once; true when everything is stored */
  flush: () => Promise<boolean>;
  close: () => void;
}

export interface SaverOptions {
  /** Others changed something: the parts in `changed`, or the settings when it is empty */
  onOthers?: (changed: readonly string[]) => void;
  onState?: (state: SaveState) => void;
  now?: () => number;
  /** Runs `work` later and gives back how to call it off */
  later?: (work: () => void, ms: number) => () => void;
}

const byTimer = (work: () => void, ms: number): (() => void) => {
  const timer = setTimeout(work, ms);
  return () => clearTimeout(timer);
};

function problemOf(err: unknown): SaveProblem {
  if (err instanceof DrawingFullError) return 'full';
  if (err instanceof DrawingDamagedError) return 'stopped';
  if (!(err instanceof DrawingRequestError)) return 'waiting';
  if (err.status === 413) return 'quota';
  return err.status >= 400 && err.status < 500 && ![401, 408, 409, 425, 429].includes(err.status) ? 'stopped' : 'waiting';
}

/** Loads a drawing and keeps it saved. Throws when it can't be loaded or read. */
export async function openDrawing(store: PieceStore, { onOthers, onState, now = Date.now, later = byTimer }: SaverOptions = {}): Promise<DrawingSaver> {
  let open: OpenDrawing = { drawing: new Map(), settings: null };
  let pieces: Pieces = NO_PIECES;
  const revisions = new Map<number, number>();
  /** Part ids, and `null` for the settings */
  const dirty = new Set<string | null>();
  let dirtySince = 0;
  let problem: SaveProblem | null = null;
  let message = '';
  let saving = false;
  let failures = 0;
  let started = false;
  let closed = false;
  let callOff = () => {};
  /** The request that runs, and everything that waits behind it */
  let line: Promise<unknown> = Promise.resolve();

  const state = (): SaveState => ({ saving, unsaved: dirty.size > 0, problem, message, room: roomLeft(pieces) });
  const tell = () => {
    if (!closed) onState?.(state());
  };
  const inLine = <T>(work: () => Promise<T>): Promise<T> => {
    const next = line.then(work);
    line = next.catch(() => undefined);
    return next;
  };

  /** Takes over loaded pieces: what they hold, where it stands and what still has to be saved */
  const take = (loaded: readonly LoadedPiece[]): void => {
    if (loaded.some(({ slot, revision }) => revision <= (revisions.get(slot) ?? 0))) throw new DrawingDamagedError();
    const slotOf = new Map(pieces.slotOf);
    const sizes = new Map(pieces.sizes);
    const seen = new Set<string>();
    const slots = new Set(loaded.map(({ slot }) => slot));
    const changed = new Set<string>();
    const settingsBefore = open.settings;
    for (const { slot, revision, size, entries, settings } of loaded) {
      revisions.set(slot, revision);
      sizes.set(slot, size);
      if (settings) {
        const joined = joinSettings(open.settings, settings);
        if (joinSettings(settings, joined) === settings) dirty.delete(null);
        open = { ...open, settings: joined };
      }
      const merged = mergeEntries(open.drawing, entries);
      open = { ...open, drawing: merged.drawing };
      for (const id of merged.changed) changed.add(id);
      for (const entry of entries) {
        const before = slotOf.get(entry.id);
        const twice = seen.has(entry.id) || (before !== undefined && before !== slot && !slots.has(before));
        slotOf.set(entry.id, slot);
        seen.add(entry.id);
        // In two pieces, the one that counts from now on gets the newest state
        if (twice) dirty.add(entry.id);
        // The piece knows all there is to know here: nothing left to save
        else if (joinEntries(entry, merged.drawing.get(entry.id) ?? entry) === entry) dirty.delete(entry.id);
      }
    }
    pieces = { slotOf, sizes };
    if (started && (changed.size > 0 || open.settings !== settingsBefore)) onOthers?.([...changed]);
  };

  const load = async (): Promise<void> => take(await store.load(revisions));

  /** Loading can leave something to save, a part that stands in two pieces, or find that all is stored */
  const loadAlone = async (): Promise<void> => {
    const before = dirty.size;
    await load();
    if (dirty.size === 0) {
      callOff();
      [problem, message, failures] = [null, '', 0];
    } else if (before === 0) {
      dirtySince = now();
      wait(SAVE_AFTER_MS);
    }
  };

  const failed = (what: string, err: unknown) => {
    console.error(`[maps] ${what} a drawing failed:`, err instanceof DrawingRequestError ? err.status : err instanceof Error ? err.name : 'unknown');
  };

  /** Stores what has changed by now. Changes made meanwhile stay for the next time. */
  const saveOnce = async (): Promise<void> => {
    const now = open;
    const ids = [...dirty];
    const { pieces: after, contents } = await packChanges(now.drawing, pieces, ids, now.settings);
    if (contents.size > 0) await store.save([...contents].map(([slot, content]) => ({ slot, revision: (revisions.get(slot) ?? 0) + 1, content })));
    for (const slot of contents.keys()) revisions.set(slot, (revisions.get(slot) ?? 0) + 1);
    pieces = after;
    for (const id of ids) {
      if (id === null ? open.settings === now.settings : open.drawing.get(id) === now.drawing.get(id)) dirty.delete(id);
    }
  };

  const save = async (): Promise<boolean> => {
    if (closed || problem === 'stopped') return dirty.size === 0;
    if (dirty.size === 0) return true;
    callOff();
    saving = true;
    tell();
    try {
      for (let conflicts = 0; ; conflicts += 1) {
        try {
          await saveOnce();
          break;
        } catch (err) {
          if (!(err instanceof DrawingRequestError) || err.status !== 409 || conflicts >= CONFLICTS_MAX) throw err;
          await load();
          if (dirty.size === 0) break;
        }
      }
      problem = null;
      message = '';
      failures = 0;
    } catch (err) {
      problem = problemOf(err);
      message = err instanceof DrawingRequestError ? err.message : '';
      failed('Saving', err);
    }
    saving = false;
    // Counted from now on: what is left was changed while it was saving, or waits for the next try
    dirtySince = now();
    if (problem === 'waiting') wait(RETRY_WAITS_MS[Math.min(failures++, RETRY_WAITS_MS.length - 1)]);
    else if (problem === null && dirty.size > 0) wait(SAVE_AFTER_MS);
    tell();
    return dirty.size === 0;
  };

  const flush = () => inLine(save);
  function wait(ms: number): void {
    callOff();
    if (!closed) callOff = later(() => void flush(), ms);
  }

  await loadAlone();
  started = true;

  return {
    current: () => open,
    state,
    change: (entries, settings) => {
      const merged = mergeEntries(open.drawing, entries);
      const joined = joinSettings(open.settings, settings ?? null);
      if (merged.changed.length === 0 && joined === open.settings) return;
      if (dirty.size === 0) dirtySince = now();
      for (const id of merged.changed) dirty.add(id);
      if (joined !== open.settings) dirty.add(null);
      open = { drawing: merged.drawing, settings: joined };
      // A failed save keeps its own time; what was too large may fit after this change
      if (problem !== 'waiting' && problem !== 'stopped') wait(Math.max(0, Math.min(SAVE_AFTER_MS, dirtySince + SAVE_AT_LATEST_MS - now())));
      tell();
    },
    refresh: () =>
      inLine(async () => {
        if (closed || problem === 'stopped') return;
        try {
          await loadAlone();
        } catch (err) {
          // A broken line is no problem here: the next signal or save loads it
          if (problemOf(err) === 'stopped') problem = 'stopped';
          failed('Loading', err);
        }
        tell();
      }),
    flush,
    close: () => {
      closed = true;
      callOff();
    },
  };
}
