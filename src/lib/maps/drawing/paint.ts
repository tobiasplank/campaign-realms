/**
 * Paints a drawing (plan 20261224_plan_map_drawing.md, step 4): one function
 * for the editor, at every zoom, and for the finished map. It paints a piece
 * of the map onto a canvas; tiles beside each other fit without a seam,
 * because everything that is blurred reaches past the piece (`REACH`).
 *
 * Blurred edges are made with shadows: `filter` on a canvas is missing in
 * Safari. A shadow is thrown from a shape that stands beside the canvas, so
 * only its blurred copy is seen.
 */
import { materialOf } from './materials';
import { outlinePoints, wallSpot, type CellPoint, type Outline } from './outline';
import { inDrawingOrder, type AreaPart, type Cut, type DrawingPart, type LinePart, type RoomPart, type StrokePart } from './parts';
import { roughBlobs } from './rough';
import { boundsOf, WALL_WIDTH, type Bounds } from './shapes';

export interface DrawnScene {
  width: number;
  height: number;
  /** Material under everything; null paints the parts alone */
  base: string | null;
  parts: readonly DrawingPart[];
}

/** The piece of the map a canvas shows: its upper left corner in cells and the pixels of one cell */
export interface Region {
  x: number;
  y: number;
  scale: number;
}

export interface Texture {
  image: CanvasImageSource;
  /** Its edge in pixels */
  edge: number;
}
/** Material or `clouds`, for a repetition that is `pixels` wide; null while it isn't there */
export type TextureOf = (name: string, pixels: number) => Texture | null;

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Cells a shadow reaches past what throws it */
export const REACH = 1.2;
/** Light and shade over large areas: cells until they repeat, how strong they are, and degrees they are turned by */
interface Clouds {
  cells: number;
  strength: number;
  turn?: number;
}
const FLOOR_CLOUDS: Clouds = { cells: 17, strength: 0.4 };
const GROUND_CLOUDS: Clouds = { cells: 23, strength: 0.75 };
/** On a large map one layer would show its repetition: there two lie across each other and grow with the map */
function groundClouds({ width, height }: DrawnScene): Clouds[] {
  const side = Math.max(width, height);
  if (side <= 2 * GROUND_CLOUDS.cells) return [GROUND_CLOUDS];
  return [
    { cells: Math.max(GROUND_CLOUDS.cells, side / 3.4), strength: 0.55 },
    { cells: Math.max(GROUND_CLOUDS.cells, side / 3.4) * 0.63, strength: 0.45, turn: 37 },
  ];
}
const DOOR_WIDTH = 0.15;
/** Percent of the width that fades out at the sides of a line */
const LINE_SOFT: Partial<Record<LinePart['line'], number>> = { road: 12, path: 45 };

/** Canvases to paint on, kept between two calls */
const kept: OffscreenCanvas[] = [];
function layer(index: number, { width, height }: { width: number; height: number }): OffscreenCanvasRenderingContext2D {
  const canvas = (kept[index] ??= new OffscreenCanvas(1, 1));
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.reset();
  return context;
}

const inCells = (context: Context, { x, y, scale }: Region, beside = 0) => context.setTransform(scale, 0, 0, scale, -x * scale - beside, -y * scale);
const inPixels = (context: Context) => context.setTransform(1, 0, 0, 1, 0, 0);

const paths = new WeakMap<DrawingPart, Path2D>();
function pathOf(part: DrawingPart, make: () => Path2D): Path2D {
  const path = paths.get(part) ?? make();
  paths.set(part, path);
  return path;
}

function outlinePath(outline: Outline): Path2D {
  const path = new Path2D();
  for (const { x, y } of outlinePoints(outline)) path.lineTo(x, y);
  path.closePath();
  return path;
}

function roughPath(points: readonly CellPoint[], radius: number): Path2D {
  const path = new Path2D();
  for (const blob of roughBlobs(points, radius)) {
    path.moveTo(blob.x + blob.radius, blob.y);
    path.arc(blob.x, blob.y, blob.radius, 0, 2 * Math.PI);
  }
  return path;
}

/** Fills with a material that lies on the map itself, in cells */
function material(context: Context, name: string, cells: number, region: Region, texture: TextureOf, turn = 0): boolean {
  const found = texture(name, cells * region.scale);
  const pattern = found && context.createPattern(found.image, 'repeat');
  if (!found || !pattern) return false;
  const size = cells / found.edge;
  pattern.setTransform(new DOMMatrix([size, 0, 0, size, 0, 0]).rotate(turn));
  context.fillStyle = pattern;
  return true;
}
const surface = (context: Context, id: string, region: Region, texture: TextureOf): boolean => {
  const known = materialOf(id);
  return known !== null && material(context, id, known.cells, region, texture);
};

/** Everything the canvas shows, in cells */
const shown = ({ canvas }: Context, { x, y, scale }: Region): [number, number, number, number] => [x, y, canvas.width / scale, canvas.height / scale];

/** Runs with every shape blurred by `fade` cells around its edge */
function blurred(context: Context, region: Region, fade: number, draw: () => void): void {
  const beside = 4 * (context.canvas.width + context.canvas.height);
  context.save();
  if (fade * region.scale > 0.5) {
    inCells(context, region, beside);
    Object.assign(context, { shadowColor: 'rgb(0 0 0)', shadowOffsetX: beside, shadowBlur: fade * region.scale });
  } else inCells(context, region);
  draw();
  context.restore();
}

/** How far a side of the stroke fades (`covers` in rub.ts reckons with the same) */
const fadeOf = (width: number, soft: number): number => (width / 2) * (soft / 100);

function rub(context: Context, region: Region, { points, width, soft }: Cut): void {
  const fade = fadeOf(width, soft);
  context.globalCompositeOperation = 'destination-out';
  blurred(context, region, fade / 2, () => {
    Object.assign(context, { lineCap: 'round', lineJoin: 'round', lineWidth: width - fade });
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const { x, y } of points) context.lineTo(x, y);
    // A way without length would leave no dot
    if (points.length === 1) context.lineTo(points[0].x + 0.001, points[0].y);
    context.stroke();
  });
  context.globalCompositeOperation = 'source-over';
}

function paintGround(context: Context, region: Region, part: StrokePart | AreaPart | LinePart, texture: TextureOf): void {
  const mask = layer(0, context.canvas);
  let fade: number;
  let path: Path2D;
  if (part.kind === 'area') {
    fade = part.soft / 50;
    path = pathOf(part, () => outlinePath(part.outline));
  } else {
    fade = fadeOf(part.width, part.kind === 'line' ? (LINE_SOFT[part.line] ?? 0) : part.soft);
    path = pathOf(part, () => roughPath(part.points, (part.width - fade) / 2));
  }
  blurred(mask, region, fade / 2, () => mask.fill(path, 'nonzero'));
  if ('cuts' in part) for (const cut of part.cuts ?? []) rub(mask, region, cut);
  mask.globalCompositeOperation = 'source-in';
  inCells(mask, region);
  if (!surface(mask, part.material, region, texture)) return;
  mask.fillRect(...shown(mask, region));
  context.globalAlpha = part.kind === 'stroke' ? part.opacity / 100 : 1;
  inPixels(context);
  context.drawImage(mask.canvas, 0, 0);
  context.globalAlpha = 1;
}

function paintFloor(context: Context, region: Region, room: RoomPart, texture: TextureOf): void {
  const path = pathOf(room, () => outlinePath(room.outline));
  inCells(context, region);
  if (surface(context, room.floor, region, texture)) context.fill(path, 'nonzero');
  context.globalAlpha = FLOOR_CLOUDS.strength;
  if (material(context, 'clouds', FLOOR_CLOUDS.cells, region, texture)) context.fill(path, 'nonzero');
  context.globalAlpha = 1;
}

/** Runs with the middle of a door as the zero point and its wall to the right */
function atOpenings(context: Context, region: Region, rooms: readonly RoomPart[], draw: (opening: RoomPart['openings'][number]) => void): void {
  for (const { outline, openings } of rooms) {
    for (const opening of openings) {
      const spot = wallSpot(outline, opening.wall, opening.at);
      inCells(context, region);
      context.translate(spot.x, spot.y);
      context.rotate((spot.turn * Math.PI) / 180);
      draw(opening);
    }
  }
}

/** Walls of one material, all as one shape: where rooms meet, one wall stands */
function paintWalls(context: Context, region: Region, id: string, rooms: readonly RoomPart[], lines: readonly LinePart[], texture: TextureOf): void {
  const { scale } = region;
  const mask = layer(0, context.canvas);
  inCells(mask, region);
  Object.assign(mask, { strokeStyle: 'rgb(40 38 34)', lineJoin: 'miter', miterLimit: 3 });
  mask.lineWidth = WALL_WIDTH;
  for (const room of rooms) if (room.wall === id) mask.stroke(pathOf(room, () => outlinePath(room.outline)));
  for (const line of lines) {
    if (line.material !== id) continue;
    mask.lineWidth = line.width;
    mask.lineCap = 'square';
    mask.beginPath();
    for (const { x, y } of line.points) mask.lineTo(x, y);
    mask.stroke();
  }
  // A door goes through every wall at its place, also the one of the room next door
  mask.globalCompositeOperation = 'destination-out';
  atOpenings(mask, region, rooms, ({ kind, width }) => {
    if (kind !== 'window') mask.fillRect(-width / 2, -WALL_WIDTH, width, 2 * WALL_WIDTH);
  });

  inPixels(context);
  context.save();
  for (const [blur, away, strength] of [[0.95, 0.1, 0.5], [0.3, 0.2, 0.75]]) {
    Object.assign(context, { shadowColor: `rgb(5 7 9 / ${strength})`, shadowBlur: blur * scale, shadowOffsetX: away * 0.8 * scale, shadowOffsetY: away * scale });
    context.drawImage(mask.canvas, 0, 0);
  }
  context.restore();

  const wall = layer(1, context.canvas);
  wall.drawImage(mask.canvas, 0, 0);
  wall.globalCompositeOperation = 'source-in';
  inCells(wall, region);
  if (!surface(wall, id, region, texture)) return;
  wall.fillRect(...shown(wall, region));
  inPixels(wall);
  wall.globalCompositeOperation = 'source-atop';
  // Light from the upper left: what the shape loses when it is moved is the edge towards or away from it
  const edge = Math.max(1, 0.035 * scale);
  for (const [way, color] of [[1, 'rgb(255 248 230 / 0.3)'], [-1, 'rgb(0 0 0 / 0.45)']] as const) {
    const rim = layer(2, context.canvas);
    rim.drawImage(mask.canvas, 0, 0);
    rim.globalCompositeOperation = 'destination-out';
    rim.drawImage(mask.canvas, way * edge, way * edge);
    rim.globalCompositeOperation = 'source-in';
    rim.fillStyle = color;
    rim.fillRect(0, 0, rim.canvas.width, rim.canvas.height);
    wall.drawImage(rim.canvas, 0, 0);
  }
  context.drawImage(wall.canvas, 0, 0);
}

function paintOpenings(context: Context, region: Region, rooms: readonly RoomPart[], texture: TextureOf): void {
  const { scale } = region;
  atOpenings(context, region, rooms, ({ kind, width }) => {
    if (kind === 'passage') return;
    const half = kind === 'window' ? 0.07 : DOOR_WIDTH / 2;
    context.save();
    Object.assign(context, { shadowColor: 'rgb(5 7 9 / 0.65)', shadowBlur: 0.1 * scale, shadowOffsetX: 0.03 * scale, shadowOffsetY: 0.04 * scale });
    if (kind === 'window') context.fillStyle = 'rgb(176 204 208)';
    else if (!surface(context, 'timber@1', region, texture)) context.fillStyle = 'rgb(84 62 42)';
    context.fillRect(-width / 2, -half, width, 2 * half);
    context.restore();
    context.lineWidth = 0.03;
    context.strokeStyle = 'rgb(20 14 9 / 0.8)';
    context.strokeRect(-width / 2, -half, width, 2 * half);
    if (kind === 'door') return;
    // Two wings of a gate, two panes of a window
    context.beginPath();
    context.moveTo(0, -half);
    context.lineTo(0, half);
    context.stroke();
  });
}

const touches = (bounds: Bounds, x: number, y: number, width: number, height: number): boolean =>
  bounds.right + REACH > x && bounds.left - REACH < x + width && bounds.bottom + REACH > y && bounds.top - REACH < y + height;

/**
 * Paints what lies in `region` onto the whole canvas. What a tile needs of
 * its neighbours (shadows, blurred edges) has to be on the canvas too, so its
 * rim of `REACH` cells is only right after it is cut off.
 */
export function paintDrawing(context: Context, scene: DrawnScene, region: Region, texture: TextureOf): void {
  const area = shown(context, region);
  const parts = inDrawingOrder(scene.parts.filter((part) => touches(boundsOf(part), ...area)));
  const rooms = parts.filter((part) => part.kind === 'room');
  const lines = parts.filter((part) => part.kind === 'line');
  const walls = lines.filter(({ line }) => line === 'wall');

  context.imageSmoothingQuality = 'high';
  inCells(context, region);
  if (scene.base !== null && surface(context, scene.base, region, texture)) context.fillRect(...area);
  for (const part of parts) if (part.kind === 'stroke' || part.kind === 'area') paintGround(context, region, part, texture);
  for (const line of lines) if (line.line === 'road' || line.line === 'path') paintGround(context, region, line, texture);
  inCells(context, region);
  for (const { cells, strength, turn } of scene.base === null ? [] : groundClouds(scene)) {
    context.globalAlpha = strength;
    if (material(context, 'clouds', cells, region, texture, turn)) context.fillRect(...area);
  }
  context.globalAlpha = 1;
  for (const room of rooms) paintFloor(context, region, room, texture);
  for (const id of new Set([...rooms.map(({ wall }) => wall), ...walls.map((line) => line.material)])) paintWalls(context, region, id, rooms, walls, texture);
  paintOpenings(context, region, rooms, texture);
  inPixels(context);
}
