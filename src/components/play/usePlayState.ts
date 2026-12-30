/**
 * Holds the play state of the character page and stores it encrypted in the
 * `state` section. Changes apply at once; saving waits a moment and folds
 * quick clicks into one save, because the server accepts one save per
 * section and second.
 *
 * One writer per character in a browser (plan
 * 20261215_plan_session_one_feedback.md, S2): with a `channel`, every page
 * holding the same play state (the sheet and the fight, in two tabs) shares
 * each change over a BroadcastChannel, and only the page holding the lock
 * (`navigator.locks`) stores and runs automatic bookings (`leader`). When it
 * closes, the next page takes over with the shared state and handle.
 *
 * When another device stored first, the server refuses the save. With
 * `rebase` the changes made here go on top of what the other device stored
 * (src/lib/play/rebase.ts); where that can't be told, the page stops storing
 * and says so (`onConflict`), because only loading it again helps. A page
 * the member comes back to asks for the newest state the same way
 * (`whenBack.ts`), and so does every open page as soon as one of the owner's
 * characters is stored, so two devices side by side show the same.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CharacterApiError, newSectionHandle, type SectionHandle } from '../../lib/characters/client';
import type { CaughtUp, LocalChanges } from '../../lib/play/rebase';
import { playLock, sharing } from '../../lib/play/playLock';
import { normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { isInt, isObject } from '../../lib/validate';
import { whenBack, type Watch } from './whenBack';

const SAVE_DELAY_MS = 1200;
/** Every stored section changes its character, which the owner's topic tells */
const OWN_TABLES = ['characters'] as const;
/**
 * "Saving" shows only while a request runs and only when it takes longer
 * than this; the wait that collects quick clicks doesn't count, and a quick
 * save shouldn't flash.
 */
const SHOW_SAVING_AFTER_MS = 300;
/** Two devices that keep overtaking each other stop here */
const CONFLICT_TRIES = 3;

export interface PlayStateStore<T = CharacterPlayState> {
  state: T;
  /**
   * Whoever waited for something since the state was shown passes a function: it gets the state as it is now, which
   * another device may have changed meanwhile. `repeated`: a change another device of the member may make as well
   * (what a DM role sent). `back`: takes an earlier change back, so damage that returns is no new hit. `booked`: nobody
   * made it by hand, the page takes it from elsewhere (a fight's events) and does so again when it is lost
   */
  update: (next: Change<T>, repeated?: boolean, back?: boolean, booked?: boolean) => void;
  /** Fits the state to the sheet: stored like a change, but nobody made one, so what other devices stored meanwhile wins */
  fit: (change: (now: T) => T) => void;
  /** Stores what was just changed without waiting for more: for a use whose effect others see already */
  storeNow: () => void;
  /** What this page last took over from another device or put back as it was, and when it last took over a state */
  taken: { readonly current: Taken<T> };
  /** This page stores the play state; others in the browser follow it (S2). Automatic bookings run only here */
  leader: boolean;
  /** Changes made here are not stored any more (or can't be): only loading the page helps */
  stopped: boolean;
  /** A save request is running (and has taken a noticeable time) */
  saving: boolean;
  /** Every change so far is stored: what waits for that (confirming a fight) may go on */
  settled: boolean;
  /** The last save failed; the next change tries again */
  failed: boolean;
  /** Key of the stored section, also when this page (or another one of the browser) stored it for the first time; null while there is none */
  sectionKey: SectionKey | null;
}

/** A new state, or how it comes from the one that holds now; the same one back changes nothing */
export type Change<T = CharacterPlayState> = T | ((now: T) => T);

export interface Taken<T = CharacterPlayState> {
  state: T | null;
  at: number;
}

export type SectionKey = Pick<SectionHandle, 'key' | 'keyVersion'>;

/** Seals and stores one revision of the play state; returns the new handle */
export type PlayStateWriter<T = CharacterPlayState> = (value: T, handle: SectionHandle) => Promise<SectionHandle>;

/** Puts what was changed here on top of what another device stored (`catchUp`, src/lib/play/rebase.ts); null when only loading the page helps */
export type PlayStateRebase<T> = (local: LocalChanges<T>) => Promise<CaughtUp<T> | 'current' | null>;

/** The section as the page last heard of it, when it follows the server by signals: a newer revision than its own means someone else stored */
export type HeardRevision = number | null;

const keep = <T,>(value: T) => value;

/** The server answered and stored nothing; after any other failure it may have */
const isRefusal = (err: unknown): err is CharacterApiError => err instanceof CharacterApiError && err.status >= 400 && err.status < 500;

/** Messages between pages of one browser; a page reads them only through `parseMessage` */
type ChannelMessage<T> =
  /** `own`: the member changed something here that is not stored; `taken`: it comes from another device or takes a change back, so it is no new hit */
  | { type: 'state'; value: T; repeated?: boolean; own?: boolean; taken?: boolean }
  /** `open`: a change after it still waits to be stored */
  | { type: 'saved'; handle: SectionHandle; value?: T; open?: boolean }
  /** A save starts; its answer may never come */
  | { type: 'saving'; value: T }
  | { type: 'hello' }
  /** The member came back to a page that does not store: the one that does looks for the newest state */
  | { type: 'look' }
  | { type: 'conflict'; own: boolean };

function parseHandle(value: unknown): SectionHandle | null {
  if (!isObject(value) || !(value.key instanceof Uint8Array) || !isInt(value.keyVersion, 1, 1_000_000) || !isInt(value.revision, 0, Number.MAX_SAFE_INTEGER)) return null;
  return { key: value.key, keyVersion: value.keyVersion, revision: value.revision };
}

function parseMessage<T>(value: unknown, parse: (value: unknown) => T | null): ChannelMessage<T> | null {
  if (!isObject(value)) return null;
  if (value.type === 'hello' || value.type === 'look') return { type: value.type };
  if (value.type === 'conflict') return { type: 'conflict', own: value.own !== false };
  if (value.type === 'saved') {
    const handle = parseHandle(value.handle);
    const stored = parse(value.value);
    return handle ? { type: 'saved', handle, ...(stored === null ? {} : { value: stored }), open: value.open === true } : null;
  }
  if (value.type === 'state' || value.type === 'saving') {
    const state = parse(value.value);
    if (state === null) return null;
    return value.type === 'saving' ? { type: 'saving', value: state } : { type: 'state', value: state, repeated: value.repeated === true, own: value.own !== false, taken: value.taken === true };
  }
  return null;
}

/**
 * Characters pass their limits (spent amounts are clamped to the sheet);
 * other play states (NPC stat blocks) pass their own `normalize`.
 */
export function usePlayState<T = CharacterPlayState>({
  keyVersion,
  initial,
  handle: initialHandle,
  limits,
  normalize = keep,
  enabled,
  store,
  channel,
  parse,
  rebase,
  heard = null,
  onConflict,
}: {
  /** Key version for a new section */
  keyVersion: number;
  initial: T;
  /** Handle of the stored section, null when there is none yet */
  handle: SectionHandle | null;
  /** Limits of a character's play state */
  limits?: PlayLimits | null;
  /** Normalizes other play states */
  normalize?: (value: T) => T;
  /** False when the section can't be written (damaged, rekey pending) */
  enabled: boolean;
  /** Owner characters and NPCs store differently (grants, signer) */
  store: PlayStateWriter<T>;
  /** Shares the state with the browser's other pages of the same section, e.g. `character:<id>` (S2) */
  channel?: string;
  /** Strict parser of a shared state (needed with `channel`) */
  parse?: (value: unknown) => T | null;
  /** Without it every save another device was faster with is a conflict */
  rebase?: PlayStateRebase<T>;
  /** With `rebase`: the revision the page last loaded; a newer one than this page holds is taken over at once */
  heard?: HeardRevision;
  /** Nothing is stored here any more; also called for every change after that. `own`: something the member changed here is lost */
  onConflict?: (own: boolean) => void;
}): PlayStateStore<T> {
  const [state, setState] = useState(initial);
  const shared = !!channel && !!parse && sharing();
  const [leader, setLeader] = useState(!shared);
  const leading = useRef(!shared);
  const latest = useRef(initial);
  const taken = useRef<Taken<T>>({ state: null, at: 0 });
  /** A change no page has stored yet (the next leader stores it) */
  const dirty = useRef(false);
  const bus = useRef<BroadcastChannel | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [settled, setSettled] = useState(true);
  const handle = useRef<SectionHandle>(initialHandle ?? newSectionHandle(keyVersion));
  const [sectionKey, setSectionKey] = useState<SectionKey | null>(initialHandle && { key: initialHandle.key, keyVersion: initialHandle.keyVersion });
  /** The section as the server holds it now; requests of DM roles open with its key */
  const takeHandle = useCallback((next: SectionHandle) => {
    handle.current = next;
    setSectionKey((known) => (known && known.keyVersion === next.keyVersion && known.key.every((byte, index) => byte === next.key[index]) ? known : { key: next.key, keyVersion: next.keyVersion }));
  }, []);
  const writer = useRef(store);
  writer.current = store;
  /** What the server held when changes were last measured, and what may have reached it since without an answer */
  const base = useRef(initial);
  const unsure = useRef<T[]>([]);
  /** Some of the changes since then may be made by another device as well */
  const repeats = useRef(false);
  /** Some of them the member made; what a DM role sent waits on the server until it is stored */
  const own = useRef(false);
  const rebaseRef = useRef(rebase);
  rebaseRef.current = rebase;
  const conflictRef = useRef(onConflict);
  conflictRef.current = onConflict;
  const conflict = useRef(false);
  const [stopped, setStopped] = useState(false);
  /** Leaves the browser's other pages of the section */
  const leave = useRef<(() => void) | null>(null);
  /** The view is gone, but its save is still under way: the others wait for it */
  const leaving = useRef<(() => void) | null>(null);
  const pending = useRef<T | null>(null);
  const running = useRef(false);
  /** Asking for the newest state; saves wait for the answer */
  const looking = useRef(false);
  /** Something was stored while this page asked or saved, so its answer may be older */
  const lookAgain = useRef(false);
  const timer = useRef<number | null>(null);
  const lastSave = useRef(0);

  const normalized = useCallback((next: T) => (limits ? (normalizePlayState(next as CharacterPlayState, limits) as T) : normalize(next)), [limits, normalize]);
  const normalizedRef = useRef(normalized);
  normalizedRef.current = normalized;

  /** Nothing is stored from here any more; a page opened now starts from what the server holds */
  const stop = useCallback((tell: boolean) => {
    if (conflict.current) return;
    conflict.current = true;
    pending.current = null;
    leading.current = false;
    setLeader(false);
    setStopped(true);
    if (tell) bus.current?.postMessage({ type: 'conflict', own: own.current } satisfies ChannelMessage<T>);
    leave.current?.();
    conflictRef.current?.(own.current);
  }, []);

  /**
   * Another device stored first: what was changed here goes on top of it.
   * Returns false when the refusal had another reason and the next change may
   * try again. `quiet`: nothing was refused, so an answer that does not fit is
   * left to the next save.
   */
  const catchUp = useCallback(async (quiet = false): Promise<boolean> => {
    if (!rebaseRef.current) {
      stop(true);
      return false;
    }
    const caught = await rebaseRef.current({ base: base.current, unsure: unsure.current, repeated: () => repeats.current, handle: handle.current, mine: () => latest.current, normalize: normalizedRef.current });
    if (caught === 'current') return false;
    if (!caught) {
      if (!quiet) stop(true);
      return false;
    }
    const { value, theirs, stored } = caught;
    takeHandle(caught.handle);
    base.current = theirs;
    unsure.current = [];
    // Until it is stored, another device may still store the same change of a DM role
    if (stored) repeats.current = own.current = false;
    latest.current = value;
    taken.current = { state: value, at: Date.now() };
    setState(value);
    // The other pages measure from here, too: one of them may have to store what is left. A state counts as not stored until `saved` follows
    const [saved, now] = [{ type: 'saved', handle: caught.handle, value: theirs, open: !stored }, { type: 'state', value, own: own.current, taken: true }] satisfies ChannelMessage<T>[];
    for (const message of stored ? [now, saved] : [saved, now]) bus.current?.postMessage(message);
    pending.current = stored ? null : value;
    if (stored) {
      dirty.current = false;
      setSettled(true);
      setFailed(false);
    }
    return true;
  }, [stop, takeHandle]);

  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const askAgain = useRef(() => {});
  const flush = useCallback(async () => {
    timer.current = null;
    if (running.current || looking.current || !pending.current) return;
    running.current = true;
    let conflicts = 0;
    while (pending.current) {
      // One save per section and second on the server; what changes until then goes along
      const wait = lastSave.current + 1100 - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      const value = pending.current;
      if (!value) break;
      pending.current = null;
      const show = window.setTimeout(() => setSaving(true), SHOW_SAVING_AFTER_MS);
      bus.current?.postMessage({ type: 'saving', value } satisfies ChannelMessage<T>);
      try {
        takeHandle(await writer.current(value, handle.current));
        base.current = value;
        unsure.current = [];
        conflicts = 0;
        if (!pending.current) repeats.current = own.current = false;
        lastSave.current = Date.now();
        if (!pending.current) {
          dirty.current = false;
          setSettled(true);
        }
        bus.current?.postMessage({ type: 'saved', handle: handle.current, value, open: pending.current !== null } satisfies ChannelMessage<T>);
        setFailed(false);
      } catch (err) {
        console.error('[play] Saving the play state failed:', err);
        lastSave.current = Date.now();
        if (!isRefusal(err)) unsure.current.push(value);
        else if (err.status === 409 && conflicts++ < CONFLICT_TRIES) {
          const caught = await catchUp().catch((failure: unknown) => {
            console.error('[play] Loading the newest play state failed:', failure);
            return false;
          });
          if (caught) continue;
        }
        // `catchUp` said so already
        if (conflict.current) break;
        setFailed(true);
        break;
      } finally {
        window.clearTimeout(show);
        setSaving(false);
      }
    }
    running.current = false;
    leaving.current?.();
    leaving.current = null;
    askAgain.current();
  }, [takeHandle, catchUp]);

  /** Stores the value soon when this page leads; otherwise the leader does */
  const schedule = useCallback(
    (value: T) => {
      dirty.current = true;
      setSettled(false);
      if (!enabled || !leading.current) return;
      pending.current = value;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [enabled, flush],
  );

  const storeNow = useCallback(() => {
    if (timer.current === null) return;
    window.clearTimeout(timer.current);
    void flush();
  }, [flush]);

  const update = useCallback(
    (next: Change<T>, repeated = false, back = false, booked = false) => {
      // Shown but not stored would be a promise nobody keeps
      if (conflict.current) {
        conflictRef.current?.(own.current || !(repeated || booked));
        return;
      }
      const changed = typeof next === 'function' ? (next as (now: T) => T)(latest.current) : next;
      if (typeof next === 'function' && changed === latest.current) return;
      const value = normalized(changed);
      latest.current = value;
      if (back) taken.current = { ...taken.current, state: value };
      setState(value);
      if (repeated) repeats.current = true;
      else if (!booked) own.current = true;
      if (!enabled) return;
      bus.current?.postMessage({ type: 'state', value, repeated, own: !repeated && !booked, taken: back } satisfies ChannelMessage<T>);
      schedule(value);
    },
    [enabled, normalized, schedule],
  );

  const heardRef = useRef(heard);
  heardRef.current = heard;
  const fit = useCallback(
    (change: (now: T) => T) => {
      if (conflict.current) return;
      const value = change(latest.current);
      base.current = change(base.current);
      if (value === latest.current) return;
      latest.current = value;
      setState(value);
      if (!enabled) return;
      bus.current?.postMessage({ type: 'state', value, own: false } satisfies ChannelMessage<T>);
      schedule(value);
    },
    [enabled, schedule],
  );

  /** The member is back: whether another device stored meanwhile. False when the server was not reached */
  const look = useRef<() => Promise<boolean>>(async () => true);
  look.current = async () => {
    if (!enabled || conflict.current || !rebaseRef.current || (handle.current.revision === 0 && !heardRef.current)) return true;
    if (running.current || looking.current) {
      lookAgain.current = true;
      return true;
    }
    if (!leading.current) {
      bus.current?.postMessage({ type: 'look' } satisfies ChannelMessage<T>);
      return true;
    }
    // Saving what is left brings both together
    if (dirty.current) {
      // One that waits for its time already is not put off by every signal
      if (timer.current === null) schedule(latest.current);
      return true;
    }
    looking.current = true;
    try {
      const behind = () => heardRef.current !== null && heardRef.current > handle.current.revision;
      // Someone may store again while the newest state loads
      for (let round = 0; round < CONFLICT_TRIES && (await catchUp(true)) && behind(); round++);
      return !behind();
    } catch (err) {
      console.error('[play] Looking for a newer play state failed:', err);
      return false;
    } finally {
      looking.current = false;
      if (pending.current && here.current) void flush();
      else askAgain.current();
    }
  };
  const here = useRef(true);
  const watch = useRef<Watch | null>(null);
  askAgain.current = () => {
    if (!lookAgain.current) return;
    lookAgain.current = false;
    watch.current?.ask();
  };
  const follows = !!rebase;
  // The page that stores asks for all windows
  useRealtime(null, OWN_TABLES, () => leading.current && watch.current?.ask(), { enabled: follows && enabled, throttleMs: 1000, catchUp: true });
  useEffect(() => {
    if (!follows) return;
    here.current = true;
    const watching = whenBack(() => look.current());
    watch.current = watching;
    return () => {
      here.current = false;
      watch.current = null;
      watching.end();
    };
  }, [follows]);

  // Someone else stored while the page is open: the same way, once nobody types here. What was stored here meanwhile is
  // compared again when it is done
  useEffect(() => {
    if (follows && settled && heard !== null && heard > handle.current.revision) watch.current?.ask();
  }, [follows, settled, heard]);

  // Pages of the same play state follow each other; one of them stores (S2)
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const parseRef = useRef(parse);
  parseRef.current = parse;
  useEffect(() => {
    if (!shared || !channel || conflict.current) return;
    const name = playLock(channel);
    const channelBus = new BroadcastChannel(name);
    bus.current = channelBus;
    channelBus.onmessage = (event: MessageEvent<unknown>) => {
      const reader = parseRef.current;
      const message = reader ? parseMessage(event.data, reader) : null;
      if (!message) return;
      if (message.type === 'hello') {
        // The leader tells a new page where things stand
        if (leading.current) {
          const now = { type: 'state', value: latest.current, repeated: repeats.current, own: own.current } satisfies ChannelMessage<T>;
          if (!dirty.current) channelBus.postMessage(now);
          channelBus.postMessage({ type: 'saved', handle: handle.current, value: base.current, open: dirty.current } satisfies ChannelMessage<T>);
          for (const value of unsure.current) channelBus.postMessage({ type: 'saving', value } satisfies ChannelMessage<T>);
          if (dirty.current) channelBus.postMessage(now);
        }
        return;
      }
      if (message.type === 'look') {
        if (leading.current) watch.current?.ask();
        return;
      }
      if (message.type === 'conflict') {
        // A change made here may have crossed the message
        if (message.own) own.current = true;
        stop(false);
        return;
      }
      if (message.type === 'saved') {
        // State and revision go together: with a newer revision of its own, this page would store an older state over it
        // Before the first save there is no key to share: the one that is stored counts
        if (message.handle.revision > (leading.current ? handle.current.revision : 0)) takeHandle(message.handle);
        if (!leading.current) {
          base.current = message.value ?? latest.current;
          unsure.current = [];
          if (message.open) return;
          repeats.current = own.current = false;
          dirty.current = false;
          setSettled(true);
        }
        return;
      }
      if (message.type === 'saving') {
        if (!leading.current) unsure.current.push(message.value);
        return;
      }
      if (message.repeated) repeats.current = true;
      if (message.own) own.current = true;
      const value = normalizedRef.current(message.value);
      latest.current = value;
      if (message.taken) taken.current = { ...taken.current, state: value };
      setState(value);
      scheduleRef.current(value);
    };
    channelBus.postMessage({ type: 'hello' } satisfies ChannelMessage<T>);
    const abort = new AbortController();
    let release: (() => void) | null = null;
    navigator.locks
      .request(name, { signal: abort.signal }, () => {
        leading.current = true;
        setLeader(true);
        // A change the former leader didn't store yet
        if (dirty.current) scheduleRef.current(latest.current);
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      })
      .catch(() => undefined);
    const close = () => {
      abort.abort();
      release?.();
      channelBus.close();
      if (bus.current === channelBus) bus.current = null;
      if (leave.current === close) leave.current = null;
    };
    leave.current = close;
    return () => {
      if (running.current && !conflict.current) leaving.current = close;
      else close();
    };
  }, [shared, channel, takeHandle, stop]);

  // Warn before leaving with an unsaved change the member made; what a DM role sent or a fight holds comes again on the next page
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      // Also after a failed save, until a later one works; after a conflict the member knows already
      if (enabledRef.current && leading.current && own.current && (dirty.current || running.current)) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  return { state, update, storeNow, fit, taken, leader, stopped: stopped || !enabled, saving, settled, failed, sectionKey };
}
