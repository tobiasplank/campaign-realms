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
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { newSectionHandle, type SectionHandle } from '../../lib/characters/client';
import { normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';
import { isInt, isObject } from '../../lib/validate';

const SAVE_DELAY_MS = 1200;
/**
 * "Saving" shows only while a request runs and only when it takes longer
 * than this; the wait that collects quick clicks doesn't count, and a quick
 * save shouldn't flash.
 */
const SHOW_SAVING_AFTER_MS = 300;

export interface PlayStateStore<T = CharacterPlayState> {
  state: T;
  update: (next: T) => void;
  /** This page stores the play state; others in the browser follow it (S2). Automatic bookings run only here */
  leader: boolean;
  /** A save request is running (and has taken a noticeable time) */
  saving: boolean;
  /** Every change so far is stored: what waits for that (confirming a fight) may go on */
  settled: boolean;
  failed: boolean;
  /** Key of the stored section, also when this page (or another one of the browser) stored it for the first time; null while there is none */
  sectionKey: SectionKey | null;
}

export type SectionKey = Pick<SectionHandle, 'key' | 'keyVersion'>;

/** Seals and stores one revision of the play state; returns the new handle */
export type PlayStateWriter<T = CharacterPlayState> = (value: T, handle: SectionHandle) => Promise<SectionHandle>;

const keep = <T,>(value: T) => value;

/** Messages between pages of one browser; a page reads them only through `parseMessage` */
type ChannelMessage<T> = { type: 'state'; value: T } | { type: 'saved'; handle: SectionHandle } | { type: 'hello' };

function parseHandle(value: unknown): SectionHandle | null {
  if (!isObject(value) || !(value.key instanceof Uint8Array) || !isInt(value.keyVersion, 1, 1_000_000) || !isInt(value.revision, 0, Number.MAX_SAFE_INTEGER)) return null;
  return { key: value.key, keyVersion: value.keyVersion, revision: value.revision };
}

function parseMessage<T>(value: unknown, parse: (value: unknown) => T | null): ChannelMessage<T> | null {
  if (!isObject(value)) return null;
  if (value.type === 'hello') return { type: 'hello' };
  if (value.type === 'saved') {
    const handle = parseHandle(value.handle);
    return handle ? { type: 'saved', handle } : null;
  }
  if (value.type === 'state') {
    const state = parse(value.value);
    return state === null ? null : { type: 'state', value: state };
  }
  return null;
}

/** Whether the browser can elect one writer; without it every page stores, as before */
const sharing = () => typeof BroadcastChannel !== 'undefined' && typeof navigator !== 'undefined' && 'locks' in navigator;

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
}): PlayStateStore<T> {
  const [state, setState] = useState(initial);
  const shared = !!channel && !!parse && sharing();
  const [leader, setLeader] = useState(!shared);
  const leading = useRef(!shared);
  const latest = useRef(initial);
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
  const pending = useRef<T | null>(null);
  const running = useRef(false);
  const timer = useRef<number | null>(null);
  const lastSave = useRef(0);

  const flush = useCallback(async () => {
    timer.current = null;
    if (running.current || !pending.current) return;
    running.current = true;
    while (pending.current) {
      const value = pending.current;
      pending.current = null;
      // One save per section and second on the server
      const wait = lastSave.current + 1100 - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      const show = window.setTimeout(() => setSaving(true), SHOW_SAVING_AFTER_MS);
      try {
        takeHandle(await writer.current(value, handle.current));
        lastSave.current = Date.now();
        if (!pending.current) {
          dirty.current = false;
          setSettled(true);
        }
        bus.current?.postMessage({ type: 'saved', handle: handle.current } satisfies ChannelMessage<T>);
        setFailed(false);
      } catch (err) {
        console.error('[play] Saving the play state failed:', err);
        lastSave.current = Date.now();
        setFailed(true);
        break;
      } finally {
        window.clearTimeout(show);
        setSaving(false);
      }
    }
    running.current = false;
  }, [takeHandle]);

  const normalized = useCallback((next: T) => (limits ? (normalizePlayState(next as CharacterPlayState, limits) as T) : normalize(next)), [limits, normalize]);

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

  const update = useCallback(
    (next: T) => {
      const value = normalized(next);
      latest.current = value;
      setState(value);
      if (!enabled) return;
      bus.current?.postMessage({ type: 'state', value } satisfies ChannelMessage<T>);
      schedule(value);
    },
    [enabled, normalized, schedule],
  );

  // Pages of the same play state follow each other; one of them stores (S2)
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  const normalizedRef = useRef(normalized);
  normalizedRef.current = normalized;
  const parseRef = useRef(parse);
  parseRef.current = parse;
  useEffect(() => {
    if (!shared || !channel) return;
    const name = `realm-play:${channel}`;
    const channelBus = new BroadcastChannel(name);
    bus.current = channelBus;
    channelBus.onmessage = (event: MessageEvent<unknown>) => {
      const reader = parseRef.current;
      const message = reader ? parseMessage(event.data, reader) : null;
      if (!message) return;
      if (message.type === 'hello') {
        // The leader tells a new page where things stand
        if (leading.current) {
          channelBus.postMessage({ type: 'state', value: latest.current } satisfies ChannelMessage<T>);
          channelBus.postMessage({ type: 'saved', handle: handle.current } satisfies ChannelMessage<T>);
        }
        return;
      }
      if (message.type === 'saved') {
        if (message.handle.revision > handle.current.revision) takeHandle(message.handle);
        if (!leading.current) {
          dirty.current = false;
          setSettled(true);
        }
        return;
      }
      const value = normalizedRef.current(message.value);
      latest.current = value;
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
    return () => {
      abort.abort();
      release?.();
      channelBus.close();
      bus.current = null;
    };
  }, [shared, channel, takeHandle]);

  // Warn before leaving with an unsaved change
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (pending.current || running.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  return { state, update, leader, saving, settled, failed, sectionKey };
}
