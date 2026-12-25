/**
 * The drawing in the editor with its undo (plan 20261224_plan_map_drawing.md,
 * step 6). For now it stays in memory; saving (saving.ts) takes its place here.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { noted, NO_HISTORY, turned, type History } from '../../../lib/maps/drawing/history';
import { mergeEntries, newWriter, partsOf, removePart, setPart, setSecret, tooManyParts, type Drawing, type DrawingEntry } from '../../../lib/maps/drawing/merge';
import type { DrawingPart } from '../../../lib/maps/drawing/parts';

export interface DrawingInHand {
  parts: readonly DrawingPart[];
  /** The newest parts, also before React has rendered them */
  current: () => readonly DrawingPart[];
  /** Stores one step; false when the drawing can't take it */
  change: (changed: readonly DrawingPart[], removed?: readonly string[]) => boolean;
  /** Hides a part or an opening from players, or shows it again */
  hide: (partId: string, of: string, on: boolean) => boolean;
  undo: (() => void) | null;
  redo: (() => void) | null;
}

interface State {
  drawing: Drawing;
  parts: readonly DrawingPart[];
  history: History;
}

export function useDrawing(): DrawingInHand {
  const [writer] = useState(newWriter);
  const [state, setState] = useState<State>(() => ({ drawing: new Map(), parts: [], history: NO_HISTORY }));
  const newest = useRef(state);

  const take = useCallback((entries: readonly DrawingEntry[], history: History) => {
    const { drawing } = mergeEntries(newest.current.drawing, entries);
    newest.current = { drawing, parts: partsOf(drawing), history };
    setState(newest.current);
  }, []);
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
      if (tooManyParts(drawing, mergeEntries(drawing, entries).drawing)) return false;
      if (entries.length > 0) take(entries, noted(history, drawing, entries));
      return true;
    },
    [take],
  );

  const change = useCallback<DrawingInHand['change']>((changed, removed = []) => step((drawing) => [...changed.map((part) => setPart(drawing, part, writer)), ...removed.map((id) => removePart(drawing, id, writer))]), [step, writer]);
  const hide = useCallback<DrawingInHand['hide']>((partId, of, on) => step((drawing) => [setSecret(drawing, partId, of, on, writer)]), [step, writer]);
  const turn = useCallback(
    (way: 'undo' | 'redo') => {
      const next = turned(newest.current.history, way, newest.current.drawing, writer);
      if (next) take(next.entries, next.history);
    },
    [take, writer],
  );
  const { parts, history } = state;
  return useMemo(
    () => ({
      parts,
      current: () => newest.current.parts,
      change,
      hide,
      undo: history.done.length > 0 ? () => turn('undo') : null,
      redo: history.undone.length > 0 ? () => turn('redo') : null,
    }),
    [parts, history, change, hide, turn],
  );
}
