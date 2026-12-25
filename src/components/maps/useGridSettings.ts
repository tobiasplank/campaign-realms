/** The grid while a DM changes it, before it is stored (plan 09, phase 3) */
import { useState } from 'react';
import { fitHexes, fitSquares, laidLike, normalized, type GridShape, type MapGrid, type Point } from '../../lib/maps/grid';
import type { MapGridSettings, MapPayload } from '../../lib/maps/map';
import type { MapSize } from '../../lib/maps/tiles';

export interface GridFit {
  from: Point;
  to: Point;
  /** Cells side by side; steps between two middles of hexagons */
  columns: number;
  rows: number;
}

/** A new grid has about this many cells across */
const CELLS_ACROSS = 30;
const LOOK = { color: 'light', opacity: 40, shown: true } as const;
const FIT_CELLS = 5;
/** While fitting, its lines have to be told from the printed ones */
const FIT_OPACITY = 80;

function fitted(shape: GridShape, { from, to, columns, rows }: GridFit): MapGrid | null {
  if (shape !== 'square') return fitHexes(shape, from, to, columns);
  return fitSquares({ x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) }, columns, rows);
}

export function useGridSettings(size: MapSize) {
  const [draft, setDraft] = useState<Pick<MapPayload, 'grid' | 'cell'> | null>(null);
  const [fit, setFit] = useState<GridFit | null>(null);
  const stored = draft?.grid ?? null;
  const fresh = fit && stored ? fitted(stored.shape, fit) : null;
  const grid: MapGridSettings | null = stored && fit ? { ...(fresh ? laidLike(stored, fresh) : stored), opacity: Math.max(stored.opacity, FIT_OPACITY) } : stored;
  const setGrid = (next: MapGridSettings | null) => setDraft((before) => before && { ...before, grid: next });
  return {
    open: draft !== null,
    grid,
    cell: draft?.cell ?? null,
    fit,
    begin: (now: Pick<MapPayload, 'grid' | 'cell'>) => setDraft({ grid: now.grid, cell: now.cell }),
    close: () => (setDraft(null), setFit(null)),
    setShape: (shape: GridShape | null) => {
      const cell = size.width / CELLS_ACROSS;
      setGrid(shape && { ...(stored ?? { ...LOOK, size: cell, originX: cell / 2, originY: cell / 2 }), shape });
    },
    change: (part: Partial<Pick<MapGridSettings, 'color' | 'opacity' | 'shown'>>) => stored && setGrid({ ...stored, ...part }),
    setCell: (cell: MapPayload['cell']) => setDraft((before) => before && { ...before, cell }),
    startFit: () => {
      const middle = { x: size.width / 2, y: size.height / 2 };
      const half = Math.min(size.width, size.height) / 8;
      const flat = stored?.shape === 'square';
      setFit({
        from: { x: middle.x - (stored?.shape === 'hex_flat' ? 0 : half), y: middle.y - (stored?.shape === 'hex_point' ? 0 : half) },
        to: { x: middle.x + (stored?.shape === 'hex_flat' ? 0 : half), y: middle.y + (flat || stored?.shape === 'hex_flat' ? half : 0) },
        columns: FIT_CELLS,
        rows: FIT_CELLS,
      });
    },
    setFit,
    dropFit: () => setFit(null),
    keepFit: () => {
      if (stored && fresh) setGrid(laidLike(stored, normalized(fresh)));
      setFit(null);
    },
  };
}
