/**
 * Drawing a map (plan 09, building plan 3): which tiles a view needs and
 * where they go. While a sharp tile is on its way, the matching part of a
 * coarser one stands in for it, so the map never shows holes. Canvas 2D
 * (measured in phase 1); everything that knows the canvas stands here.
 */
import { levelCount, levelFor, tileArea, tilePixels, visibleTiles, type MapSize, type MapView, type TileAt } from '../tiles';

/** Tiles for the screen: the coarsest one first (it stands in for all others), then what is visible from the middle outwards */
export function neededTiles(size: MapSize, view: MapView, pixelRatio: number): TileAt[] {
  const top = levelCount(size) - 1;
  const level = levelFor(size, view.scale, pixelRatio);
  const middle = { x: view.x + view.width / view.scale / 2, y: view.y + view.height / view.scale / 2 };
  const away = (tile: TileAt) => {
    const area = tileArea(size, tile);
    return Math.hypot(area.x + area.width / 2 - middle.x, area.y + area.height / 2 - middle.y);
  };
  const visible = visibleTiles(size, view, level).sort((a, b) => away(a) - away(b));
  return level === top ? visible : [{ level: top, x: 0, y: 0 }, ...visible];
}

export interface Piece<T> {
  picture: T;
  /** Part of the picture */
  from: { x: number; y: number; width: number; height: number };
  /** Place on the canvas, in its own pixels */
  to: { x: number; y: number; width: number; height: number };
}

/** What to draw for a view with the pictures that are there; neighbours share their rounded edges, so no seams show */
export function piecesOf<T>(size: MapSize, view: MapView, pixelRatio: number, get: (tile: TileAt) => T | null): Piece<T>[] {
  const top = levelCount(size) - 1;
  const scale = view.scale * pixelRatio;
  const pieces: Piece<T>[] = [];
  for (const tile of visibleTiles(size, view, levelFor(size, view.scale, pixelRatio))) {
    const area = tileArea(size, tile);
    for (let level = tile.level; level <= top; level += 1) {
      const step = 2 ** (level - tile.level);
      const source: TileAt = { level, x: Math.floor(tile.x / step), y: Math.floor(tile.y / step) };
      const picture = get(source);
      if (!picture) continue;
      const whole = tileArea(size, source);
      const pixels = tilePixels(size, source);
      const across = pixels.width / whole.width;
      const down = pixels.height / whole.height;
      const left = Math.round((area.x - view.x) * scale);
      const upper = Math.round((area.y - view.y) * scale);
      pieces.push({
        picture,
        from: { x: (area.x - whole.x) * across, y: (area.y - whole.y) * down, width: area.width * across, height: area.height * down },
        to: { x: left, y: upper, width: Math.round((area.x + area.width - view.x) * scale) - left, height: Math.round((area.y + area.height - view.y) * scale) - upper },
      });
      break;
    }
  }
  return pieces;
}

export function drawMap(canvas: HTMLCanvasElement, size: MapSize, view: MapView, pixelRatio: number, get: (tile: TileAt) => ImageBitmap | null): void {
  const width = Math.round(view.width * pixelRatio);
  const height = Math.round(view.height * pixelRatio);
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  for (const { picture, from, to } of piecesOf(size, view, pixelRatio, get)) context.drawImage(picture, from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height);
}
