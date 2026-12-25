/**
 * An open drawing in the editor with its undo (plan
 * 20261224_plan_map_drawing.md, step 6). It is stored by itself (saving.ts);
 * what others changed comes in through the change signal of the campaign.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pieceStore } from '../../../lib/maps/drawing/client';
import { noted, NO_HISTORY, turned, type History } from '../../../lib/maps/drawing/history';
import { mergeEntries, newWriter, partsOf, removePart, setPart, setSecret, tooManyParts, type Drawing, type DrawingEntry } from '../../../lib/maps/drawing/merge';
import type { DrawingPart } from '../../../lib/maps/drawing/parts';
import type { Followed } from '../../../lib/maps/drawing/places';
import { openDrawing, type DrawingSaver, type SaveState } from '../../../lib/maps/drawing/saving';
import { setSettings, type DrawingSettings, type StampedSettings } from '../../../lib/maps/drawing/settings';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const LIVE_TABLES = ['campaign_map_drawings'] as const;
const HEAD_TABLES = ['campaign_content'] as const;

export interface DrawingInHand {
  parts: readonly DrawingPart[];
  settings: StampedSettings;
  saved: SaveState;
  /** The newest parts, also before React has rendered them */
  current: () => readonly DrawingPart[];
  currentSettings: () => StampedSettings;
  /** Stores one step; false when the drawing can't take it */
  change: (changed: readonly DrawingPart[], removed?: readonly string[]) => boolean;
  /** Takes over what changed on the finished map; no step to undo */
  follow: (followed: Followed, settings: Partial<DrawingSettings>) => void;
  /** Hides a part or an opening from players, or shows it again */
  hide: (partId: string, of: string, on: boolean) => boolean;
  /** Changes some or all settings */
  setUp: (change: Partial<DrawingSettings>) => void;
  undo: (() => void) | null;
  redo: (() => void) | null;
  /** Stores everything now; false when something is left */
  flush: () => Promise<boolean>;
}

interface State {
  drawing: Drawing;
  parts: readonly DrawingPart[];
  settings: StampedSettings;
  history: History;
}

interface OpenSaver {
  saver: DrawingSaver;
  /** What the drawing had when it was opened */
  settings: StampedSettings;
  /** Set by the editor that shows it */
  listen: (listener: { others: () => void; state: (state: SaveState) => void }) => () => void;
}

/** Opens a drawing; `failed` when it can't be loaded or read */
export function useSaver(campaignId: string, { id, key }: { id: string; key: string }): OpenSaver | 'failed' | null {
  const [open, setOpen] = useState<OpenSaver | 'failed' | null>(null);
  useEffect(() => {
    let active = true;
    let saver: DrawingSaver | null = null;
    const listeners = new Set<Parameters<OpenSaver['listen']>[0]>();
    openDrawing(pieceStore(campaignId, id, key), {
      onOthers: () => listeners.forEach((listener) => listener.others()),
      onState: (state) => listeners.forEach((listener) => listener.state(state)),
    })
      .then((opened) => {
        saver = opened;
        if (!active) return opened.close();
        const { settings } = opened.current();
        // Never stored completely
        if (!settings) return setOpen('failed');
        setOpen({
          saver: opened,
          settings,
          listen: (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
          },
        });
      })
      .catch((err: unknown) => {
        console.error('[maps] Opening a drawing failed:', err instanceof Error ? err.name : 'unknown');
        if (active) setOpen('failed');
      });
    return () => {
      active = false;
      saver?.close();
    };
  }, [campaignId, id, key]);
  return open;
}

export function useDrawing(campaignId: string, { saver, settings: first, listen }: OpenSaver): DrawingInHand {
  const [writer] = useState(newWriter);
  const read = useCallback((history: History): State => {
    const { drawing, settings } = saver.current();
    return { drawing, parts: partsOf(drawing), settings: settings ?? first, history };
  }, [saver, first]);
  const [state, setState] = useState<State>(() => read(NO_HISTORY));
  const [saved, setSaved] = useState(saver.state);
  const newest = useRef(state);

  const show = useCallback((history: History) => {
    const next = read(history);
    const { parts } = newest.current;
    // The same list as long as no part changed, so nothing is painted again when only the settings do
    if (parts.length === next.parts.length && parts.every((part, index) => part === next.parts[index])) next.parts = parts;
    newest.current = next;
    setState(newest.current);
  }, [read]);
  useEffect(() => {
    // What happened between opening and now
    setSaved(saver.state());
    return listen({ others: () => show(newest.current.history), state: setSaved });
  }, [listen, saver, show]);
  useRealtime(campaignId, LIVE_TABLES, () => void saver.refresh(), { throttleMs: 1000 });
  // Deleting a drawing changes only its head; loading it then says that it is gone
  useRealtime(campaignId, HEAD_TABLES, (signals) => signals.some(({ op }) => op === 'DELETE') && void saver.refresh(), { throttleMs: 1000 });
  // Whoever switches to another tab or closes the device
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && void saver.flush();
    document.addEventListener('visibilitychange', hidden);
    return () => document.removeEventListener('visibilitychange', hidden);
  }, [saver]);

  const take = useCallback((entries: readonly DrawingEntry[], history: History) => {
    saver.change(entries);
    show(history);
  }, [saver, show]);
  const step = useCallback(
    (make: (drawing: Drawing) => (DrawingEntry | null)[]): boolean => {
      const { drawing, history } = newest.current;
      let entries: DrawingEntry[];
      try {
        entries = make(drawing).filter((entry) => entry !== null);
      } catch (err) {
        // A part with too many marks (merge.ts)
        if (err instanceof RangeError) return false;
        throw err;
      }
      // A full drawing still takes changes and deletes, no new parts
      if (saver.state().room === 'full' && entries.some(({ id }) => !drawing.has(id))) return false;
      if (tooManyParts(drawing, mergeEntries(drawing, entries).drawing)) return false;
      if (entries.length > 0) take(entries, noted(history, drawing, entries));
      return true;
    },
    [saver, take],
  );

  const change = useCallback<DrawingInHand['change']>((changed, removed = []) => step((drawing) => [...changed.map((part) => setPart(drawing, part, writer)), ...removed.map((id) => removePart(drawing, id, writer))]), [step, writer]);
  const hide = useCallback<DrawingInHand['hide']>((partId, of, on) => step((drawing) => [setSecret(drawing, partId, of, on, writer)]), [step, writer]);
  const setUp = useCallback((change: Partial<DrawingSettings>) => {
    const { step: _step, writer: _writer, ...before } = newest.current.settings;
    saver.change([], setSettings(newest.current.settings, { ...before, ...change }, writer));
    show(newest.current.history);
  }, [saver, show, writer]);
  const follow = useCallback<DrawingInHand['follow']>(({ changed, removed }, settings) => {
    const { drawing, history } = newest.current;
    const entries = [...changed.map((part) => setPart(drawing, part, writer)), ...removed.map((id) => removePart(drawing, id, writer))].filter((entry) => entry !== null);
    if (entries.length > 0 && !tooManyParts(drawing, mergeEntries(drawing, entries).drawing)) take(entries, history);
    setUp(settings);
  }, [take, setUp, writer]);
  const turn = useCallback(
    (way: 'undo' | 'redo') => {
      const next = turned(newest.current.history, way, newest.current.drawing, writer);
      if (next) take(next.entries, next.history);
    },
    [take, writer],
  );
  const { parts, settings, history } = state;
  return useMemo(
    () => ({
      parts,
      settings,
      saved,
      current: () => newest.current.parts,
      currentSettings: () => newest.current.settings,
      change,
      hide,
      setUp,
      follow,
      undo: history.done.length > 0 ? () => turn('undo') : null,
      redo: history.undone.length > 0 ? () => turn('redo') : null,
      flush: saver.flush,
    }),
    [parts, settings, saved, history, change, hide, setUp, follow, turn, saver],
  );
}
