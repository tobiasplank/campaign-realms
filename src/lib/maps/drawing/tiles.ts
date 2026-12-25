/**
 * The painted drawing on the screen (plan 20261224_plan_map_drawing.md, step
 * 4). Painting thousands of parts anew for every movement would be too slow,
 * so the map is painted in tiles that are kept: moving only lays them out
 * again, zooming paints finer ones while the old ones stand in, and a change
 * paints only the tiles it touches.
 */
import { edgeFor, picturesOf } from './objects';
import { paintDrawing, REACH, type DrawnScene, type TextureOf } from './paint';
import type { Bounds } from './shapes';

const EDGE = 512;
/** Time for painting in one picture of the screen, so moving stays smooth */
const BUDGET_MS = 10;

interface Tile {
  canvas: OffscreenCanvas;
  level: number;
  x: number;
  y: number;
  /** Shown until it is painted anew */
  old: boolean;
  /** Painted while a material was still on its way */
  waiting: boolean;
}

/** The shown part: upper left corner in cells, pixels of the canvas for one cell */
export interface DrawnView {
  x: number;
  y: number;
  scale: number;
}

/** Levels grow by the root of two, so a tile is never shown much smaller than it was painted */
const levelOf = (scale: number): number => Math.ceil(2 * Math.log2(scale) - 1e-6);
const scaleOf = (level: number): number => 2 ** (level / 2);

export interface DrawnTiles {
  /** Another state of the drawing; `changed` says where */
  show: (scene: DrawnScene, changed: readonly Bounds[] | 'all') => void;
  /** A material arrived */
  refresh: () => void;
  /** Lays the drawing onto the canvas; true when all of it is up to date */
  draw: (context: CanvasRenderingContext2D, view: DrawnView) => boolean;
}

export function openDrawnTiles(first: DrawnScene, texture: TextureOf, kept: number): DrawnTiles {
  let scene = first;
  const tiles = new Map<string, Tile>();
  let work: OffscreenCanvas | null = null;

  const paint = (level: number, x: number, y: number, canvas: OffscreenCanvas): boolean => {
    const scale = scaleOf(level);
    const rim = Math.ceil(REACH * scale);
    const edge = EDGE + 2 * rim;
    work ??= new OffscreenCanvas(1, 1);
    if (work.width !== edge) Object.assign(work, { width: edge, height: edge });
    const [context, target] = [work.getContext('2d'), canvas.getContext('2d')];
    if (!context || !target) throw new Error('canvas');
    context.reset();
    let waiting = false;
    paintDrawing(context, scene, { x: (x * EDGE - rim) / scale, y: (y * EDGE - rim) / scale, scale }, (name, pixels) => {
      const found = texture(name, pixels);
      const source = picturesOf(name);
      waiting ||= source !== null && (found === null || found.edge < edgeFor(source.edges, pixels));
      return found;
    });
    target.reset();
    target.drawImage(work, -rim, -rim);
    return waiting;
  };

  const lay = (context: CanvasRenderingContext2D, tile: Tile, view: DrawnView) => {
    const size = (EDGE / scaleOf(tile.level)) * view.scale;
    const [left, top] = [tile.x * size - view.x * view.scale, tile.y * size - view.y * view.scale];
    if (left > context.canvas.width || top > context.canvas.height || left + size < 0 || top + size < 0) return;
    // Neighbours share their rounded edges, so no seam shows
    const [x, y] = [Math.round(left), Math.round(top)];
    context.drawImage(tile.canvas, x, y, Math.round(left + size) - x, Math.round(top + size) - y);
  };

  return {
    show: (next, changed) => {
      scene = next;
      for (const tile of tiles.values()) {
        const size = EDGE / scaleOf(tile.level);
        const [left, top] = [tile.x * size, tile.y * size];
        if (changed === 'all' || changed.some((area) => area.right + REACH > left && area.left - REACH < left + size && area.bottom + REACH > top && area.top - REACH < top + size)) tile.old = true;
      }
    },
    refresh: () => {
      for (const tile of tiles.values()) if (tile.waiting) tile.old = true;
    },
    draw: (context, view) => {
      const { canvas } = context;
      const level = levelOf(view.scale);
      const size = EDGE / scaleOf(level);
      const start = performance.now();
      const [right, bottom] = [Math.min(scene.width, view.x + canvas.width / view.scale), Math.min(scene.height, view.y + canvas.height / view.scale)];
      const seen: Tile[] = [];
      let done = true;
      let missing = false;
      let painted = 0;
      for (let y = Math.floor(Math.max(0, view.y) / size); y * size < bottom; y += 1) {
        for (let x = Math.floor(Math.max(0, view.x) / size); x * size < right; x += 1) {
          const key = `${level}/${x}/${y}`;
          let tile = tiles.get(key);
          if (!tile || tile.old) {
            if (painted === 0 || performance.now() - start < BUDGET_MS) {
              painted += 1;
              const surface = tile?.canvas ?? new OffscreenCanvas(EDGE, EDGE);
              tile = { canvas: surface, level, x, y, old: false, waiting: paint(level, x, y, surface) };
            } else done = false;
          }
          if (!tile) {
            missing = true;
            continue;
          }
          // The ones used last are kept longest
          tiles.delete(key);
          tiles.set(key, tile);
          seen.push(tile);
        }
      }
      const [left, top] = [Math.round(-view.x * view.scale), Math.round(-view.y * view.scale)];
      context.save();
      context.beginPath();
      context.rect(left, top, Math.round((scene.width - view.x) * view.scale) - left, Math.round((scene.height - view.y) * view.scale) - top);
      context.clip();
      context.imageSmoothingQuality = 'high';
      if (missing) for (const tile of [...tiles.values()].filter((other) => other.level !== level).sort((a, b) => Math.abs(b.level - level) - Math.abs(a.level - level))) lay(context, tile, view);
      for (const tile of seen) lay(context, tile, view);
      context.restore();
      for (const key of tiles.keys()) {
        if (tiles.size <= Math.max(kept, seen.length)) break;
        tiles.delete(key);
      }
      return done;
    },
  };
}
