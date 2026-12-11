/**
 * Holds the play state of the character page and stores it encrypted in the
 * `state` section. Changes apply at once; saving waits a moment and folds
 * quick clicks into one save, because the server accepts one save per
 * section and second.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { newSectionHandle, type SectionHandle } from '../../lib/characters/client';
import { normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../lib/play/state';

const SAVE_DELAY_MS = 1200;
/**
 * "Saving" shows only while a request runs and only when it takes longer
 * than this; the wait that collects quick clicks doesn't count, and a quick
 * save shouldn't flash.
 */
const SHOW_SAVING_AFTER_MS = 300;

export interface PlayStateStore {
  state: CharacterPlayState;
  update: (next: CharacterPlayState) => void;
  /** A save request is running (and has taken a noticeable time) */
  saving: boolean;
  failed: boolean;
}

/** Seals and stores one revision of the play state; returns the new handle */
export type PlayStateWriter = (value: CharacterPlayState, handle: SectionHandle) => Promise<SectionHandle>;

export function usePlayState({
  keyVersion,
  initial,
  handle: initialHandle,
  limits,
  enabled,
  store,
}: {
  /** Key version for a new section */
  keyVersion: number;
  initial: CharacterPlayState;
  /** Handle of the stored section, null when there is none yet */
  handle: SectionHandle | null;
  limits: PlayLimits | null;
  /** False when the section can't be written (damaged, rekey pending) */
  enabled: boolean;
  /** Owner characters and NPCs store differently (grants, signer) */
  store: PlayStateWriter;
}): PlayStateStore {
  const [state, setState] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const handle = useRef<SectionHandle>(initialHandle ?? newSectionHandle(keyVersion));
  const writer = useRef(store);
  writer.current = store;
  const pending = useRef<CharacterPlayState | null>(null);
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
        handle.current = await writer.current(value, handle.current);
        lastSave.current = Date.now();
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
  }, []);

  const update = useCallback(
    (next: CharacterPlayState) => {
      const value = limits ? normalizePlayState(next, limits) : next;
      setState(value);
      if (!enabled) return;
      pending.current = value;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS);
    },
    [enabled, flush, limits],
  );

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

  return { state, update, saving, failed };
}
