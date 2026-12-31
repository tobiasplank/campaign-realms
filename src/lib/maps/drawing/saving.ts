/**
 * An open drawing and how it is saved (plan 20261224_plan_map_drawing.md,
 * section 3). By itself 5 seconds after the last change, at the latest 30
 * after the first, and only pieces that changed. When someone else saved
 * first, their pieces are loaded and merged by the rule of merge.ts, then it
 * goes on. Unsaved changes stay in memory and are never written to the
 * device; the page asks `unsaved` before it lets someone leave.
 *
 * What others send over the live channel (together.ts) shows at once, but the
 * browser that made it saves it: `hear`. Only when they leave before it is
 * stored, or the server still doesn't know it after a while, it is saved
 * here too, at once: several may do so, whoever comes second finds it stored.
 * Otherwise all who draw would save everything and refuse each other. Until
 * then it counts as unsaved here as well.
 *
 * One request at a time, so numbers and revisions of the pieces always
 * belong to the state they were made from.
 */
import { DrawingDamagedError, DrawingRequestError, type LoadedPiece, type PieceStore } from './client';
import { joinEntries, mergeEntries, newWriter, type Drawing, type DrawingEntry } from './merge';
import { trackPending, type FieldStamps } from './pending';
import { DrawingFullError, NO_PIECES, packChanges, roomLeft, SETTINGS_SLOT, type Pieces, type RoomLeft } from './pieces';
import { joinSettings, type StampedSettings } from './settings';

export const SAVE_AFTER_MS = 5000;
export const SAVE_AT_LATEST_MS = 30_000;
/** Later than anyone saves by themselves, so nobody saves a part while its author is still at it */
export const HEARD_FOR_MS = 45_000;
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
  /** Something that shows here isn't stored yet, also what others have made */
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
  /** Shows changes the editor `from` has made and will save; `stamps` tell of its parts which field was changed when */
  hear: (entries: Iterable<DrawingEntry>, settings: StampedSettings | null, from: string, stamps?: ReadonlyMap<string, FieldStamps>) => void;
  /** When the fields of a part as it stands were changed */
  stampsOf: (entry: DrawingEntry) => FieldStamps;
  /** Hears of parts that got changes of others and of this editor put together here (pending.ts); gives back how to stop */
  onCarried: (listener: (ids: readonly string[]) => void) => () => void;
  /** Saves here at once what was heard and isn't stored: from an editor that left, or all of it */
  adopt: (from?: string) => void;
  /** Made here and not stored yet */
  unsaved: () => { entries: DrawingEntry[]; settings: StampedSettings | null };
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
  /** Who changes are by that put states of others together (pending.ts) */
  writer?: string;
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
export async function openDrawing(store: PieceStore, { onOthers, onState, now = Date.now, later = byTimer, writer = newWriter() }: SaverOptions = {}): Promise<DrawingSaver> {
  let open: OpenDrawing = { drawing: new Map(), settings: null };
  let pieces: Pieces = NO_PIECES;
  const revisions = new Map<number, number>();
  /** Part ids, and `null` for the settings */
  const dirty = new Set<string | null>();
  /** Heard and not known to be stored; who sent it and when. Never something that is dirty too. */
  const heard = new Map<string | null, { from: string; at: number }>();
  const pending = trackPending(writer);
  const carriers = new Set<(ids: readonly string[]) => void>();
  let dirtySince = 0;
  let problem: SaveProblem | null = null;
  let message = '';
  let saving = false;
  let failures = 0;
  let started = false;
  let closed = false;
  let callOff = () => {};
  let callOffHeard = () => {};
  /** The request that runs, and everything that waits behind it */
  let line: Promise<unknown> = Promise.resolve();

  const state = (): SaveState => ({ saving, unsaved: dirty.size + heard.size > 0, problem, message, room: roomLeft(pieces) });
  const tell = () => {
    if (!closed) onState?.(state());
  };
  const inLine = <T>(work: () => Promise<T>): Promise<T> => {
    const next = line.then(work);
    line = next.catch(() => undefined);
    return next;
  };

  const mine = (id: string | null) => {
    dirty.add(id);
    heard.delete(id);
  };
  const stored = (id: string | null) => {
    dirty.delete(id);
    heard.delete(id);
    const state = id === null ? undefined : open.drawing.get(id);
    if (state) pending.stored(state);
  };
  /** Takes over parts from somewhere else, with what was changed here and they don't know */
  const arrive = (entries: Iterable<DrawingEntry>, stamps?: ReadonlyMap<string, FieldStamps>): { changed: string[]; carried: string[] } => {
    const next = new Map(open.drawing);
    const [changed, carried] = [new Set<string>(), new Set<string>()];
    for (const one of entries) {
      const current = next.get(one.id);
      const { entry, carried: anew } = pending.arrived(current, one, stamps?.get(one.id));
      if (entry === current) continue;
      next.set(one.id, entry);
      changed.add(one.id);
      if (anew) carried.add(one.id);
    }
    if (changed.size > 0) open = { ...open, drawing: next };
    carried.forEach(mine);
    return { changed: [...changed], carried: [...carried] };
  };
  const tellCarried = (ids: readonly string[]) => {
    if (ids.length > 0) carriers.forEach((listener) => listener(ids));
  };

  /** Takes over loaded pieces: what they hold, where it stands and what still has to be saved */
  const take = (loaded: readonly LoadedPiece[]): void => {
    if (loaded.some(({ slot, revision }) => revision <= (revisions.get(slot) ?? 0))) throw new DrawingDamagedError();
    const slotOf = new Map(pieces.slotOf);
    const sizes = new Map(pieces.sizes);
    const seen = new Set<string>();
    const slots = new Set(loaded.map(({ slot }) => slot));
    const [changed, carried] = [new Set<string>(), new Set<string>()];
    const settingsBefore = open.settings;
    for (const { slot, revision, size, entries, settings } of loaded) {
      revisions.set(slot, revision);
      sizes.set(slot, size);
      if (settings) {
        const joined = joinSettings(open.settings, settings);
        if (joinSettings(settings, joined) === settings) stored(null);
        open = { ...open, settings: joined };
      }
      const arrived = arrive(entries);
      for (const id of arrived.changed) changed.add(id);
      for (const id of arrived.carried) carried.add(id);
      for (const entry of entries) {
        const before = slotOf.get(entry.id);
        const twice = seen.has(entry.id) || (before !== undefined && before !== slot && !slots.has(before));
        slotOf.set(entry.id, slot);
        seen.add(entry.id);
        // In two pieces, the one that counts from now on gets the newest state
        if (twice) mine(entry.id);
        // The piece knows all there is to know here: nothing left to save
        else if (joinEntries(entry, open.drawing.get(entry.id) ?? entry) === entry) stored(entry.id);
      }
    }
    pieces = { slotOf, sizes };
    if (started && (changed.size > 0 || open.settings !== settingsBefore)) onOthers?.([...changed]);
    tellCarried([...carried]);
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
      if (id === null ? open.settings === now.settings : open.drawing.get(id) === now.drawing.get(id)) stored(id);
      else {
        const state = id === null ? undefined : now.drawing.get(id);
        if (state) pending.stored(state);
      }
    }
    // A piece is stored with everything in it, also what was only heard
    for (const id of [...heard.keys()]) {
      const slot = id === null ? SETTINGS_SLOT : after.slotOf.get(id);
      if (slot !== undefined && contents.has(slot) && (id === null ? open.settings === now.settings : open.drawing.get(id) === now.drawing.get(id))) heard.delete(id);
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

  /** A failed save keeps its own time; what was too large may fit after this change */
  const saveSoon = () => {
    if (problem !== 'waiting' && problem !== 'stopped') wait(Math.max(0, Math.min(SAVE_AFTER_MS, dirtySince + SAVE_AT_LATEST_MS - now())));
  };
  /** Takes heard changes over as if they were made here */
  const adoptThose = (due: (one: { from: string; at: number }) => boolean) => {
    const ids = [...heard].flatMap(([id, one]) => (due(one) ? [id] : []));
    if (closed || ids.length === 0) return;
    if (dirty.size === 0) dirtySince = now();
    ids.forEach(mine);
    // Nobody else may do it
    if (problem !== 'waiting' && problem !== 'stopped') wait(0);
    tell();
  };
  /** Looks again when the oldest of them is due */
  function watchHeard(): void {
    callOffHeard();
    if (closed || heard.size === 0) return;
    const oldest = Math.min(...[...heard.values()].map(({ at }) => at));
    callOffHeard = later(() => {
      adoptThose(({ at }) => at + HEARD_FOR_MS <= now());
      watchHeard();
    }, Math.max(0, oldest + HEARD_FOR_MS - now()));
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
      for (const id of merged.changed) {
        const after = merged.drawing.get(id);
        if (after) pending.made(open.drawing.get(id), after);
        mine(id);
      }
      if (joined !== open.settings) mine(null);
      open = { drawing: merged.drawing, settings: joined };
      saveSoon();
      tell();
    },
    hear: (entries, settings, from, stamps) => {
      if (closed) return;
      const before = dirty.size;
      const arrived = arrive(entries, stamps);
      const joined = joinSettings(open.settings, settings);
      const changed: (string | null)[] = joined === open.settings ? arrived.changed : [...arrived.changed, null];
      if (changed.length === 0) return;
      // Changed here as well: what is saved then holds both
      for (const id of changed) if (!dirty.has(id)) heard.set(id, { from, at: now() });
      open = { ...open, settings: joined };
      watchHeard();
      // Put together here, so nobody else may ever store it
      if (arrived.carried.length > 0) {
        if (before === 0) dirtySince = now();
        saveSoon();
      }
      tell();
      onOthers?.(arrived.changed);
      tellCarried(arrived.carried);
    },
    stampsOf: pending.stampsOf,
    onCarried: (listener) => {
      carriers.add(listener);
      return () => void carriers.delete(listener);
    },
    adopt: (from) => adoptThose((one) => from === undefined || one.from === from),
    unsaved: () => ({ entries: [...dirty].flatMap((id) => (id === null ? [] : (open.drawing.get(id) ?? []))), settings: dirty.has(null) ? open.settings : null }),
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
      callOffHeard();
    },
  };
}
