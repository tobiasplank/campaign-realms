/** The grid while a DM changes it, before it is stored (plan 09, phase 3) */
import { useState } from 'react';
import { farCorner, fitHexes, fitSquares, laidLike, normalized, refined, type GridShape, type MapGrid, type Point } from '../../lib/maps/grid';
import type { MapGridSettings, MapPayload } from '../../lib/maps/map';
import { scaleFrom, type CellScale } from '../../lib/maps/measure';
import type { MapSize } from '../../lib/maps/tiles';

interface Marks {
  from: Point;
  to: Point;
}

/** What lies on the map while something is set by hand */
export type GridTool =
  /** A frame over printed squares, or two middles of printed hexagons; `columns` are steps between those */
  | (Marks & { kind: 'fit'; columns: number; rows: number; uneven: boolean })
  /** One corner far away from the frame: `from` where `base` shows it, `to` where it is printed */
  | (Marks & { kind: 'end'; base: MapGrid; uneven: boolean })
  /** Two points whose distance is known */
  | (Marks & { kind: 'known'; length: CellScale | null });

/** A new grid has about this many cells across */
const CELLS_ACROSS = 30;
const LOOK = { color: 'light', opacity: 40, shown: true } as const;
const FIT_CELLS = 4;
/** While fitting, its lines have to be told from the printed ones */
const FIT_OPACITY = 80;

/** The grid a tool gives; null when what lies on the map can't be one */
function laid(shape: GridShape, tool: GridTool | null): MapGrid | null {
  if (tool?.kind === 'end') return refined(tool.base, tool.from, tool.to, tool.uneven);
  if (tool?.kind !== 'fit') return null;
  const { from, to, columns, rows, uneven } = tool;
  if (shape !== 'square') return fitHexes(shape, from, to, columns);
  return fitSquares({ x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) }, columns, rows, uneven);
}

type Look = Pick<MapGridSettings, 'color' | 'opacity' | 'shown' | 'dashed' | 'exact'>;

export function useGridSettings(size: MapSize) {
  const [draft, setDraft] = useState<Pick<MapPayload, 'grid' | 'cell'> | null>(null);
  const [tool, setTool] = useState<GridTool | null>(null);
  const stored = draft?.grid ?? null;
  const fresh = stored && laid(stored.shape, tool);
  const fitting = tool !== null && tool.kind !== 'known';
  const grid: MapGridSettings | null = stored && fitting ? { ...laidLike(stored, fresh ?? (tool.kind === 'end' ? tool.base : stored)), opacity: Math.max(stored.opacity, FIT_OPACITY) } : stored;
  /** The scale two points with a known distance give */
  const known = stored && tool?.kind === 'known' && tool.length ? scaleFrom(stored, tool.from, tool.to, tool.length) : null;
  const setGrid = (next: MapGridSettings | null) => setDraft((before) => before && { ...before, grid: next });
  const setCell = (cell: MapPayload['cell']) => setDraft((before) => before && { ...before, cell });
  const middle = { x: size.width / 2, y: size.height / 2 };
  // Small enough to stand whole above the panel of a phone
  const half = Math.min(size.width, size.height) / 12;
  return {
    open: draft !== null,
    grid,
    cell: known ?? draft?.cell ?? null,
    tool,
    /** What lies on the map gives a grid or a scale */
    ready: tool?.kind === 'known' ? known !== null : fresh !== null,
    begin: (now: Pick<MapPayload, 'grid' | 'cell'>) => setDraft({ grid: now.grid, cell: now.cell }),
    close: () => (setDraft(null), setTool(null)),
    setShape: (shape: GridShape | null) => {
      const cell = size.width / CELLS_ACROSS;
      setGrid(shape && { ...(stored ?? { ...LOOK, size: cell, originX: cell / 2, originY: cell / 2 }), shape });
    },
    change: (part: Partial<Look>) => {
      if (!stored) return;
      const { dashed, exact, ...rest } = { ...stored, ...part };
      setGrid({ ...rest, ...(dashed ? { dashed } : {}), ...(exact ? { exact } : {}) });
    },
    setCell,
    startFit: () => {
      const shape = stored?.shape;
      const [wide, high] = [shape === 'hex_flat' ? 0 : half, shape === 'hex_point' ? 0 : half];
      setTool({ kind: 'fit', from: { x: middle.x - wide, y: middle.y - high }, to: { x: middle.x + wide, y: middle.y + high }, columns: FIT_CELLS, rows: FIT_CELLS, uneven: stored?.stretch !== undefined });
    },
    /** Goes on to the other end of the map, with the grid the frame gives */
    startEnd: () => {
      if (tool?.kind !== 'fit' || !fresh) return;
      const corner = farCorner(fresh, size);
      setTool({ kind: 'end', base: fresh, from: corner, to: corner, uneven: tool.uneven });
    },
    startKnown: () => setTool({ kind: 'known', from: { x: middle.x - half, y: middle.y }, to: { x: middle.x + half, y: middle.y }, length: null }),
    setTool,
    dropTool: () => setTool(null),
    keepTool: () => {
      if (known) setCell(known);
      else if (stored && fresh) setGrid(laidLike(stored, normalized(fresh)));
      setTool(null);
    },
  };
}
