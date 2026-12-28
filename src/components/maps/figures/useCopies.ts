/** The figures of a map as players see them (plan 20261227_plan_map_figures.md, sections 5.2 to 5.4), and moving their own */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FogRequestError } from '../../../lib/maps/fog/client';
import type { SeenFigure } from '../../../lib/maps/figures/figure';
import { shownFigures } from '../../../lib/maps/figures/seen';
import { loadCopies, moveOwnFigure, ownFigure, type CopySource, type OpenedCopy } from '../../../lib/maps/figures/store';
import type { Point } from '../../../lib/maps/grid';
import { useRealtime } from '../../../lib/realtime/useRealtime';

const LIVE_TABLES = ['campaign_map_figures'] as const;

export type MoveResult = 'moved' | 'unseen' | 'failed';

export interface CopiesInHand {
  /** Counted as in the copies */
  figures: readonly SeenFigure[];
  canMove: (character: string) => boolean;
  /** Puts an own figure somewhere; it stands there at once and goes back when that isn't possible */
  move: (character: string, to: Point) => Promise<MoveResult>;
  /** Whether a group of an own character can see a place, so that it could stand there */
  sees: (character: string, at: Point) => boolean;
  failed: boolean;
}

/** `sources` null: nothing to load. A new list loads anew. */
export function useCopies(campaignId: string, sources: readonly CopySource[] | null): CopiesInHand {
  const [copies, setCopies] = useState<readonly OpenedCopy[]>([]);
  const [failed, setFailed] = useState(false);
  /** Own figures on their way to the server */
  const [ahead, setAhead] = useState<ReadonlyMap<string, Point>>(new Map());
  /** For moves that are taken back later */
  const now = useRef(copies);
  now.current = copies;
  const runs = useRef(0);
  const load = useCallback(async () => {
    if (!sources) return;
    const run = (runs.current += 1);
    try {
      const { copies: loaded } = await loadCopies(campaignId, sources);
      // A later one knows more
      if (run !== runs.current) return;
      setCopies(loaded);
      setFailed(false);
    } catch (err) {
      console.error('[maps] Loading the figures failed:', err instanceof Error ? err.name : 'unknown');
      if (run === runs.current) setFailed(true);
    }
  }, [campaignId, sources]);
  useEffect(() => {
    void load();
    return () => {
      runs.current += 1;
    };
  }, [load]);
  useRealtime(campaignId, LIVE_TABLES, () => void load(), { enabled: sources !== null, throttleMs: 300, catchUp: true });

  const figures = useMemo(
    () => shownFigures(copies).map((figure) => (figure.of.kind === 'character' ? { ...figure, ...ahead.get(figure.of.id) } : figure)),
    [copies, ahead],
  );
  const canMove = (character: string) => copies.some((copy) => ownFigure(copy, character) !== null);
  // Of somebody in two groups, the one that can see the place
  const copyAt = (character: string, at: Point) => now.current.find((copy) => ownFigure(copy, character) !== null && copy.isOpen(at));
  const move = async (character: string, to: Point): Promise<MoveResult> => {
    const copy = copyAt(character, to);
    if (!copy) return 'unseen';
    setAhead((before) => new Map(before).set(character, to));
    let result: MoveResult = 'moved';
    try {
      if (!(await moveOwnFigure(campaignId, copy, character, to))) result = 'unseen';
    } catch (err) {
      console.error('[maps] Moving a figure failed:', err instanceof Error ? err.name : 'unknown');
      result = err instanceof FogRequestError && err.status === 403 ? 'unseen' : 'failed';
    }
    await load();
    // Another move of the same figure may have started meanwhile
    setAhead((before) => (before.get(character) === to ? new Map([...before].filter(([id]) => id !== character)) : before));
    return result;
  };
  return { figures, canMove, move, sees: (character, at) => copyAt(character, at) !== undefined, failed };
}
