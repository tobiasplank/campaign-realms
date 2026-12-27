/**
 * Fog over a map (plan 20261225_plan_map_fog.md): clouds or parchment on a
 * canvas of its own, with holes where something is seen. The clouds belong to
 * the map and move with it; while zooming, a coarser and a finer size of them
 * melt into each other. DM roles see the map through it, with the stroke they
 * are drawing. Everything that draws fog stands here.
 */
import { FOG_CELL } from '../fog/cells';
import type { FogShape as Stroke } from '../fog/mask';
import type { Point } from '../grid';
import type { FogLook } from '../map';
import type { MapSize, MapView } from '../tiles';
import { fogShape, RIM_CELLS } from './fogShape';
import type { FogCells } from './scene';

export interface FogPicture {
  cells: FogCells;
  look: FogLook;
}

/** What a DM role is drawing */
export interface FogStroke {
  shape: Stroke | null;
  uncover: boolean;
  /** The brush under the pointer */
  brush: { at: Point; radius: number } | null;
}

export interface FogPainter {
  /** `start`: where the map lies, counted from the common start */
  set: (fog: FogPicture, start: Point) => void;
  draw: (view: MapView, ratio: number, stroke?: FogStroke | null) => void;
  close: () => void;
}

export interface FogPlace {
  /** Players see fog all around; for DM roles it is thin and ends with the map */
  as: 'player' | 'dm';
  size: MapSize;
}

/** Width of a tile of clouds or parchment on the screen; the finer size is up to half, the coarser up to twice as wide */
const TILE_PX: Record<FogLook, number> = { clouds: 900, parchment: 480 };
/** How much of the map DM roles can't see through the fog */
const THIN = 0.66;
const LINE = { light: 'rgb(255 250 235 / 0.95)', dark: 'rgb(20 14 8 / 0.8)' } as const;

const isLight = (): boolean => document.documentElement.dataset.mode === 'light';

/** A picture with one pixel for a cell: a color, as solid as `alpha` says */
function cellPicture(columns: number, rows: number, alpha: Uint8ClampedArray, [red, green, blue]: readonly [number, number, number]): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width: columns, height: rows });
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const pixels = context.createImageData(columns, rows);
  alpha.forEach((value, index) => pixels.data.set([red, green, blue, value], index * 4));
  context.putImageData(pixels, 0, 0);
  return canvas;
}

export function openFogPainter(canvas: HTMLCanvasElement, { as, size }: FogPlace, onReady: () => void): FogPainter {
  let fog: FogPicture | null = null;
  let layers: { hole: HTMLCanvasElement; rim: HTMLCanvasElement | null; shadow: HTMLCanvasElement | null } | null = null;
  let closed = false;
  let start: Point = { x: 0, y: 0 };
  const pictures = new Map<string, HTMLImageElement | null>();
  /** Null until it is there; without it the fog is plain */
  const picture = (name: string): HTMLImageElement | null => {
    const known = pictures.get(name);
    if (known !== undefined) return known;
    pictures.set(name, null);
    const image = Object.assign(new Image(), { src: `/maps/${name}.webp` });
    image.decode().then(
      () => {
        if (closed) return;
        pictures.set(name, image);
        onReady();
      },
      () => console.error('[maps] Loading a picture of the fog failed'),
    );
    return null;
  };

  /** Fills styles for the fog, the second one laid over the first */
  const texture = (context: CanvasRenderingContext2D, look: FogLook, view: MapView, ratio: number): { style: CanvasPattern; share: number }[] => {
    const image = picture(look === 'parchment' ? 'parchment' : `clouds-${isLight() ? 'light' : 'dark'}`);
    if (!image) return [];
    const wanted = Math.log2(TILE_PX[look] / (image.width * view.scale)) + 1;
    const level = Math.floor(wanted);
    return [level, level + 1].flatMap((size, index) => {
      const style = context.createPattern(image, 'repeat');
      if (!style) return [];
      const scale = view.scale * ratio * 2 ** (size - 1);
      const tile = image.width * scale;
      const from = (value: number) => (-value * view.scale * ratio) % tile;
      style.setTransform(new DOMMatrix([scale, 0, 0, scale, from(view.x + start.x), from(view.y + start.y)]));
      return [{ style, share: index === 0 ? 1 : wanted - level }];
    });
  };

  return {
    set: (next, from) => {
      [fog, start] = [next, from];
      const { columns, rows, hole, rim, shadow } = fogShape(next.cells, { look: next.look, beyond: as === 'dm' ? 'nothing' : 'fog', start: { column: Math.round(start.x / FOG_CELL), row: Math.round(start.y / FOG_CELL) } });
      layers = { hole: cellPicture(columns, rows, hole, [0, 0, 0]), rim: rim && cellPicture(columns, rows, rim, [58, 34, 14]), shadow: shadow && cellPicture(columns, rows, shadow, [12, 8, 4]) };
    },
    draw: (view, ratio, stroke = null) => {
      const [width, height] = [Math.round(view.width * ratio), Math.round(view.height * ratio)];
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      const context = canvas.getContext('2d');
      if (!context) return;
      context.globalCompositeOperation = 'source-over';
      context.clearRect(0, 0, width, height);
      if (!fog || !layers) return;
      const scale = view.scale * ratio;
      const [left, top] = [-view.x * scale, -view.y * scale];
      context.save();
      if (as === 'dm') {
        context.beginPath();
        context.rect(Math.round(left), Math.round(top), Math.round(size.width * scale), Math.round(size.height * scale));
        context.clip();
      }
      const { look } = fog;
      const styles = texture(context, look, view, ratio);
      /** Draws with the fog itself as the color */
      const withFog = (draw: () => void) => {
        if (styles.length === 0) {
          context.fillStyle = context.strokeStyle = isLight() ? 'rgb(190 194 190)' : 'rgb(48 55 58)';
          draw();
        }
        for (const { style, share } of styles) {
          context.globalAlpha = share;
          context.fillStyle = context.strokeStyle = style;
          draw();
        }
        context.globalAlpha = 1;
      };
      withFog(() => context.fillRect(0, 0, width, height));
      if (look === 'parchment' && !isLight()) {
        context.fillStyle = 'rgb(0 0 0 / 0.42)';
        context.fillRect(0, 0, width, height);
      }
      const cell = FOG_CELL * scale;
      const lay = (layer: HTMLCanvasElement, mode: GlobalCompositeOperation) => {
        context.globalCompositeOperation = mode;
        context.imageSmoothingQuality = 'high';
        context.drawImage(layer, left - RIM_CELLS * cell, top - RIM_CELLS * cell, layer.width * cell, layer.height * cell);
      };
      if (layers.rim) lay(layers.rim, 'source-atop');
      lay(layers.hole, 'destination-out');
      if (stroke?.shape) {
        context.globalCompositeOperation = stroke.uncover ? 'destination-out' : 'source-over';
        withFog(() => paintStroke(context, stroke.shape, left, top, scale, true));
      }
      if (layers.shadow && !stroke?.shape) lay(layers.shadow, 'destination-over');
      context.globalCompositeOperation = 'source-over';
      if (as === 'dm') {
        context.globalCompositeOperation = 'destination-in';
        context.fillStyle = `rgb(0 0 0 / ${THIN})`;
        context.fillRect(0, 0, width, height);
        context.globalCompositeOperation = 'source-over';
      }
      context.restore();
      if (!stroke) return;
      for (const [color, line] of [[LINE.dark, 3.5], [LINE.light, 1.5]] as const) {
        context.strokeStyle = color;
        context.lineWidth = line * ratio;
        if (stroke.shape && stroke.shape.kind !== 'brush') paintStroke(context, stroke.shape, left, top, scale, false);
        if (!stroke.brush) continue;
        context.beginPath();
        context.arc(left + stroke.brush.at.x * scale, top + stroke.brush.at.y * scale, stroke.brush.radius * scale, 0, 2 * Math.PI);
        context.stroke();
      }
    },
    close: () => {
      closed = true;
      pictures.clear();
      layers = null;
    },
  };
}

/** The shape filled, or only its outline */
function paintStroke(context: CanvasRenderingContext2D, shape: Stroke | null, left: number, top: number, scale: number, filled: boolean): void {
  if (!shape || shape.kind === 'all') return;
  const at = ({ x, y }: Point) => [left + x * scale, top + y * scale] as const;
  context.beginPath();
  if (shape.kind === 'brush' || shape.kind === 'area') {
    shape.points.forEach((point, index) => (index === 0 ? context.moveTo(...at(point)) : context.lineTo(...at(point))));
    if (shape.kind === 'brush') {
      const [first] = shape.points;
      // A tap leaves a round spot
      if (first && shape.points.length === 1) context.lineTo(at(first)[0] + 0.01, at(first)[1]);
      Object.assign(context, { lineWidth: shape.radius * 2 * scale, lineCap: 'round', lineJoin: 'round' });
      context.stroke();
      return;
    }
    context.closePath();
  } else {
    const [[fromX, fromY], [toX, toY]] = [at(shape.from), at(shape.to)];
    if (shape.kind === 'box') context.rect(Math.min(fromX, toX), Math.min(fromY, toY), Math.abs(toX - fromX), Math.abs(toY - fromY));
    else context.ellipse((fromX + toX) / 2, (fromY + toY) / 2, Math.abs(toX - fromX) / 2, Math.abs(toY - fromY) / 2, 0, 0, 2 * Math.PI);
  }
  if (filled) context.fill('evenodd');
  else context.stroke();
}
