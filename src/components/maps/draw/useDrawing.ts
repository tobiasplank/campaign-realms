/**
 * An open drawing in the editor with its undo (plan
 * 20261224_plan_map_drawing.md, step 6). It is stored by itself (saving.ts);
 * what others changed comes in over the live channel at once (useTogether.ts)
 * and, once stored, through the change signal of the campaign.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pieceStore } from '../../../lib/maps/drawing/client';
import { rebased } from '../../../lib/maps/drawing/fields';
import { noted, NO_HISTORY, turned, type History } from '../../../lib/maps/drawing/history';
import { mergeEntries, newWriter, partsOf, removePart, setPart, setSecret, tooManyParts, type Drawing, type DrawingEntry } from '../../../lib/maps/drawing/merge';
import type { DrawingPart } from '../../../lib/maps/drawing/parts';
import type { Followed } from '../../../lib/maps/drawing/places';
import { openDrawing, type DrawingSaver, type SaveState } from '../../../lib/maps/drawing/saving';
import { setSettings, type DrawingSettings, type StampedSettings } from '../../../lib/maps/drawing/settings';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import type { MapAccess } from '../OpenMapPage';
import { useTogether, type TogetherInHand } from './useTogether';

const LIVE_TABLES = ['campaign_map_drawings'] as const;
const HEAD_TABLES = ['campaign_content'] as const;
const ROLE_TABLES = ['campaign_members'] as const;
/** By then the last packet of somebody who lost the role has arrived */
const LAST_PACKETS_MS = 3000;

export interface DrawingInHand {
  parts: readonly DrawingPart[];
  settings: StampedSettings;
  saved: SaveState;
  /** Who else has it open and what they hold */
  together: Omit<TogetherInHand, 'changed'>;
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
  /** Stores everything now, also what others have drawn and not stored yet; false when something is left */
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

interface DrawingListener {
  /** Somebody else has the part now that was held here */
  onLost: (id: string, userId: string) => void;
  /** A step can't go back or forward while somebody else is changing one of its parts */
  onBusy: (userId: string) => void;
}

export function useDrawing(access: MapAccess, drawingId: string, { saver, settings: first, listen }: OpenSaver, { onLost, onBusy }: DrawingListener): DrawingInHand {
  const { campaignId } = access;
  const [writer] = useState(newWriter);
  const read = useCallback((history: History): State => {
    const { drawing, settings } = saver.current();
    return { drawing, parts: partsOf(drawing), settings: settings ?? first, history };
  }, [saver, first]);
  const [state, setState] = useState<State>(() => read(NO_HISTORY));
  const [saved, setSaved] = useState(saver.state);
  const newest = useRef(state);
  /** What the panel shows, a moment behind `newest` when others change something */
  const shown = useRef(state.drawing);
  shown.current = state.drawing;
  const { changed: tellOthers, peers, broken, hold, busy, finishing, pull, pulled, watchPulls } = useTogether(access, drawingId, saver, saved.problem === 'stopped', onLost);

  const others = useRef({ peers, onBusy });
  others.current = { peers, onBusy };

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
  // Whoever is no DM any more hears it now and not only with the next stroke: loading is refused then (saving.ts)
  const lastPackets = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(lastPackets.current), []);
  useRealtime(
    campaignId,
    ROLE_TABLES,
    () => {
      // Whoever it was can't store their last changes any more, nor say goodbye
      void saver.refresh().then(() => saver.adopt());
      clearTimeout(lastPackets.current);
      lastPackets.current = setTimeout(() => saver.adopt(), LAST_PACKETS_MS);
    },
    { throttleMs: 200 },
  );
  useEffect(() => {
    // Also what others have made: they may be gone without anybody knowing yet
    const store = () => {
      saver.adopt();
      void saver.flush();
    };
    // Whoever switches to another tab or closes the device
    const hidden = () => document.visibilityState === 'hidden' && store();
    document.addEventListener('visibilitychange', hidden);
    // Leaving all the same after the page asked (DrawPage.tsx): what is under way by then still arrives
    window.addEventListener('beforeunload', store);
    window.addEventListener('pagehide', store);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('beforeunload', store);
      window.removeEventListener('pagehide', store);
    };
  }, [saver]);

  const take = useCallback((entries: readonly DrawingEntry[], history: History) => {
    saver.change(entries);
    tellOthers(entries.map(({ id }) => id));
    show(history);
  }, [saver, show, tellOthers]);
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

  const change = useCallback<DrawingInHand['change']>((changed, removed = []) => step((drawing) => [
    ...changed.map((part) => {
      const [was, now] = [shown.current.get(part.id)?.part, drawing.get(part.id)?.part];
      return setPart(drawing, was && now ? rebased(was, part, now) : part, writer);
    }),
    ...removed.map((id) => removePart(drawing, id, writer)),
  ]), [step, writer]);
  const hide = useCallback<DrawingInHand['hide']>((partId, of, on) => step((drawing) => [setSecret(drawing, partId, of, on, writer)]), [step, writer]);
  const setUp = useCallback((change: Partial<DrawingSettings>) => {
    const { step: _step, writer: _writer, ...before } = newest.current.settings;
    saver.change([], setSettings(newest.current.settings, { ...before, ...change }, writer));
    tellOthers([null]);
    show(newest.current.history);
  }, [saver, show, tellOthers, writer]);
  const follow = useCallback<DrawingInHand['follow']>(({ changed, removed }, settings) => {
    const { drawing, history } = newest.current;
    const entries = [...changed.map((part) => setPart(drawing, part, writer)), ...removed.map((id) => removePart(drawing, id, writer))].filter((entry) => entry !== null);
    if (entries.length > 0 && !tooManyParts(drawing, mergeEntries(drawing, entries).drawing)) take(entries, history);
    setUp(settings);
  }, [take, setUp, writer]);
  const turn = useCallback(
    (way: 'undo' | 'redo') => {
      const next = turned(newest.current.history, way, newest.current.drawing, writer);
      if (!next) return;
      const busyOne = others.current.peers.find(({ holds, busy }) => busy && next.entries.some(({ id }) => id === holds));
      // The step stays where it is and can be tried again
      if (busyOne) others.current.onBusy(busyOne.userId);
      else take(next.entries, next.history);
    },
    [take, writer],
  );
  const { parts, settings, history } = state;
  return useMemo(
    () => ({
      parts,
      settings,
      saved,
      together: { peers, broken, hold, busy, finishing, pull, pulled, watchPulls },
      current: () => newest.current.parts,
      currentSettings: () => newest.current.settings,
      change,
      hide,
      setUp,
      follow,
      undo: history.done.length > 0 ? () => turn('undo') : null,
      redo: history.undone.length > 0 ? () => turn('redo') : null,
      flush: () => {
        saver.adopt();
        return saver.flush();
      },
    }),
    [parts, settings, saved, peers, broken, hold, busy, finishing, pull, pulled, watchPulls, history, change, hide, setUp, follow, turn, saver],
  );
}
