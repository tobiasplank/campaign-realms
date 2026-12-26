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
import { LETTER_FONT, LETTER_PX, LETTERS } from './letters';
import { materialOf, waterOf } from './materials';
import { objectOf } from './objects';
import { outlinePoints, wallSpot, type Outline } from './outline';
import { inDrawingOrder, type AreaPart, type Cut, type DrawingPart, type LabelPart, type LinePart, type ObjectPart, type RoomPart, type StrokePart } from './parts';
import { roughBlobs, waterBlobs, type Blob } from './rough';
import { ruinOf, type Ruin } from './ruin';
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
/** Material, object, `clouds` or `letters`, for a picture that is `pixels` wide; null while it isn't there */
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
const INK = { letters: 'rgb(247 240 220)', rim: 'rgb(18 16 12 / 0.85)' } as const;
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

function blobPath(blobs: readonly Blob[]): Path2D {
  const path = new Path2D();
  for (const blob of blobs) {
    path.moveTo(blob.x + blob.radius, blob.y);
    path.arc(blob.x, blob.y, blob.radius, 0, 2 * Math.PI);
  }
  return path;
}

interface RuinPaths {
  bites: Path2D;
  stones: Path2D;
  bare: Path2D;
}
const ruins = new WeakMap<RoomPart, RuinPaths>();
/** Null for a room that is whole */
function ruinPaths(room: RoomPart): RuinPaths | null {
  if (room.decay === 0) return null;
  const known = ruins.get(room);
  if (known) return known;
  const { bites, stones, bare }: Ruin = ruinOf(room);
  const all = { bites: blobPath(bites), stones: new Path2D(), bare: blobPath(bare) };
  for (const stone of stones) {
    all.stones.moveTo(stone[0].x, stone[0].y);
    for (const { x, y } of stone.slice(1)) all.stones.lineTo(x, y);
    all.stones.closePath();
  }
  ruins.set(room, all);
  return all;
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

/** Browsers cut a wider blur of a large shape off, each tile somewhere else */
const BLUR_MOST = 48;

/** Runs with every shape blurred by `fade` cells around its edge; paint onto `target` */
function blurred(context: Context, region: Region, fade: number, draw: (target: Context) => void): void {
  const smaller = (fade * region.scale) / BLUR_MOST;
  if (smaller > 1) {
    // So wide a blur loses nothing when it is painted smaller
    const { width, height } = context.canvas;
    const small = layer(4, { width: Math.ceil(width / smaller), height: Math.ceil(height / smaller) });
    blurred(small, { ...region, scale: region.scale / smaller }, fade * 0.999, draw);
    context.save();
    inPixels(context);
    context.drawImage(small.canvas, 0, 0, small.canvas.width * smaller, small.canvas.height * smaller);
    context.restore();
    return;
  }
  const beside = 4 * (context.canvas.width + context.canvas.height);
  context.save();
  if (fade * region.scale > 0.5) {
    inCells(context, region, beside);
    Object.assign(context, { shadowColor: 'rgb(0 0 0)', shadowOffsetX: beside, shadowBlur: fade * region.scale });
  } else inCells(context, region);
  draw(context);
  context.restore();
}

/** How far a side of the stroke fades (`covers` in rub.ts reckons with the same) */
const fadeOf = (width: number, soft: number): number => (width / 2) * (soft / 100);

function rub(context: Context, region: Region, { points, width, soft }: Cut): void {
  const fade = fadeOf(width, soft);
  context.globalCompositeOperation = 'destination-out';
  blurred(context, region, fade / 2, (target) => {
    Object.assign(target, { lineCap: 'round', lineJoin: 'round', lineWidth: width - fade });
    target.beginPath();
    target.moveTo(points[0].x, points[0].y);
    for (const { x, y } of points) target.lineTo(x, y);
    // A way without length would leave no dot
    if (points.length === 1) target.lineTo(points[0].x + 0.001, points[0].y);
    target.stroke();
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
    path = pathOf(part, () => blobPath(roughBlobs(part.points, (part.width - fade) / 2)));
  }
  blurred(mask, region, fade / 2, (target) => target.fill(path, 'nonzero'));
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

/** How far the shore reaches out of the water, and how wide the shallows are, in cells */
const SHORE = 0.55;
const SHALLOWS = 2.4;

/** All water of one kind as one shape, so a river flows into a lake without a line between them */
function paintWater(context: Context, region: Region, id: string, parts: readonly (AreaPart | LinePart)[], texture: TextureOf): void {
  const kind = waterOf(id);
  if (!kind) return;
  const pathOfWater = (part: AreaPart | LinePart) =>
    pathOf(part, () => {
      if (part.kind === 'line') return blobPath(waterBlobs(part.points, part.width / 2));
      const path = outlinePath(part.outline);
      const edge = outlinePoints(part.outline);
      path.addPath(blobPath(waterBlobs([...edge, edge[0]], 0.4)));
      return path;
    });
  const mask = layer(0, context.canvas);
  inCells(mask, region);
  for (const part of parts) {
    const own = layer(1, context.canvas);
    inCells(own, region);
    own.fill(pathOfWater(part), 'nonzero');
    if (part.kind === 'area') for (const cut of part.cuts ?? []) rub(own, region, { ...cut, soft: 0 });
    inPixels(mask);
    mask.drawImage(own.canvas, 0, 0);
  }
  const beside = 4 * (context.canvas.width + context.canvas.height);
  /** The shape blurred; drawn more than once its edge moves outwards */
  const spread = (target: Context, blur: number, times: number) => {
    target.save();
    inPixels(target);
    Object.assign(target, { shadowColor: 'rgb(0 0 0)', shadowBlur: Math.max(1, blur * region.scale), shadowOffsetX: beside });
    for (let time = 0; time < times; time += 1) target.drawImage(mask.canvas, -beside, 0);
    target.restore();
  };
  const fill = (target: Context) => target.fillRect(...shown(target, region));

  const shore = layer(1, context.canvas);
  spread(shore, SHORE, 4);
  shore.globalCompositeOperation = 'source-in';
  inCells(shore, region);
  if (surface(shore, kind.shore, region, texture)) {
    fill(shore);
    inPixels(context);
    context.drawImage(shore.canvas, 0, 0);
  }

  const water = layer(1, context.canvas);
  water.drawImage(mask.canvas, 0, 0);
  water.globalCompositeOperation = 'source-in';
  inCells(water, region);
  if (!surface(water, id, region, texture)) return;
  fill(water);
  inPixels(water);
  water.globalCompositeOperation = 'source-atop';

  // Half as strong at the edge as far inside, and more so with every further layer
  const depth = layer(2, context.canvas);
  spread(depth, 0.95, 1);
  depth.globalCompositeOperation = 'destination-in';
  const wide = layer(3, context.canvas);
  blurred(wide, region, SHALLOWS, (target) => {
    const all = new Path2D();
    for (const part of parts) all.addPath(pathOfWater(part));
    target.fill(all, 'nonzero');
  });
  for (let time = 0; time < 2; time += 1) depth.drawImage(wide.canvas, 0, 0);
  depth.globalCompositeOperation = 'source-in';
  depth.fillStyle = kind.deep;
  depth.fillRect(0, 0, depth.canvas.width, depth.canvas.height);
  water.globalAlpha = 0.85;
  water.drawImage(depth.canvas, 0, 0);

  const foam = layer(2, context.canvas);
  foam.drawImage(mask.canvas, 0, 0);
  foam.globalCompositeOperation = 'destination-out';
  spread(foam, 0.32, 2);
  foam.globalCompositeOperation = 'source-in';
  foam.fillStyle = 'rgb(226 240 236)';
  foam.fillRect(0, 0, foam.canvas.width, foam.canvas.height);
  water.globalAlpha = 0.55;
  water.drawImage(foam.canvas, 0, 0);
  inPixels(context);
  context.drawImage(water.canvas, 0, 0);
}

function paintFloor(context: Context, region: Region, room: RoomPart, texture: TextureOf): void {
  const path = pathOf(room, () => outlinePath(room.outline));
  inCells(context, region);
  if (surface(context, room.floor, region, texture)) context.fill(path, 'nonzero');
  const ruin = ruinPaths(room);
  if (ruin) {
    const mask = layer(0, context.canvas);
    blurred(mask, region, 0.22, (target) => target.fill(ruin.bare, 'nonzero'));
    mask.globalCompositeOperation = 'source-in';
    inCells(mask, region);
    if (surface(mask, 'earth@1', region, texture)) {
      mask.fillRect(...shown(mask, region));
      context.save();
      context.clip(path, 'nonzero');
      inPixels(context);
      context.drawImage(mask.canvas, 0, 0);
      context.restore();
    }
  }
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
  for (const room of rooms) {
    if (room.wall !== id) continue;
    const path = pathOf(room, () => outlinePath(room.outline));
    const ruin = ruinPaths(room);
    if (!ruin) {
      mask.stroke(path);
      continue;
    }
    // On its own: a whole wall of the room next door stays whole
    const own = layer(1, context.canvas);
    inCells(own, region);
    Object.assign(own, { strokeStyle: mask.strokeStyle, fillStyle: mask.strokeStyle, lineJoin: 'miter', miterLimit: 3, lineWidth: WALL_WIDTH });
    own.stroke(path);
    own.globalCompositeOperation = 'destination-out';
    own.fill(ruin.bites, 'nonzero');
    own.globalCompositeOperation = 'source-over';
    own.fill(ruin.stones, 'nonzero');
    inPixels(mask);
    mask.drawImage(own.canvas, 0, 0);
    inCells(mask, region);
  }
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

/** From here on it throws the shadow of a tree, in metres */
const TALL = 3;

/** A thing with the shadow of its height; light comes from the upper left, however it is turned */
export function paintObject(context: Context, region: Region, part: ObjectPart, texture: TextureOf): void {
  const object = objectOf(part.asset);
  const found = object && texture(part.asset, Math.max(part.width, part.height) * region.scale);
  if (!object || !found) return;
  /** In cells */
  const high = (object.high * part.width) / object.width;
  const shadow = Math.min(object.high >= TALL ? 0.5 : 0.17, high * 0.12 + 0.035) * region.scale;
  context.save();
  inCells(context, region);
  context.translate(part.x, part.y);
  context.rotate((part.turn * Math.PI) / 180);
  if (part.mirrored) context.scale(-1, 1);
  Object.assign(context, { shadowColor: 'rgb(5 7 9 / 0.6)', shadowBlur: 1.5 * shadow, shadowOffsetX: 0.6 * shadow, shadowOffsetY: 0.75 * shadow });
  context.drawImage(found.image, -part.width / 2, -part.height / 2, part.width, part.height);
  context.restore();
}

/** Pale letters with a dark rim, as the names of places (maps.late.css) */
export function paintLabel(context: Context, region: Region, { text, x, y, size, turn }: LabelPart, texture: TextureOf): void {
  if (!texture(LETTERS.name, 1)) return;
  context.save();
  inCells(context, region);
  context.translate(x, y);
  context.rotate((turn * Math.PI) / 180);
  context.scale(size / LETTER_PX, size / LETTER_PX);
  Object.assign(context, { font: LETTER_FONT, textAlign: 'center', textBaseline: 'middle', lineJoin: 'round', lineWidth: 0.14 * LETTER_PX, strokeStyle: INK.rim, fillStyle: INK.letters, shadowColor: INK.rim, shadowBlur: 0.16 * size * region.scale });
  context.strokeText(text, 0, 0);
  context.shadowColor = 'transparent';
  context.fillText(text, 0, 0);
  context.restore();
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
  if (scene.base !== null && surface(context, scene.base, region, texture)) {
    context.fillRect(...area);
    const open = waterOf(scene.base);
    if (open) {
      Object.assign(context, { globalAlpha: 0.7, fillStyle: open.deep });
      context.fillRect(...area);
      context.globalAlpha = 1;
    }
  }
  const waters = new Map<string, (AreaPart | LinePart)[]>();
  for (const part of parts) {
    if (part.kind !== 'stroke' && part.kind !== 'area' && part.kind !== 'line') continue;
    if (part.kind !== 'stroke' && waterOf(part.material)) waters.set(part.material, [...(waters.get(part.material) ?? []), part]);
    else if (part.kind !== 'line') paintGround(context, region, part, texture);
  }
  for (const [id, all] of waters) paintWater(context, region, id, all, texture);
  for (const line of lines) if ((line.line === 'road' || line.line === 'path') && !waterOf(line.material)) paintGround(context, region, line, texture);
  inCells(context, region);
  for (const { cells, strength, turn } of scene.base === null ? [] : groundClouds(scene)) {
    context.globalAlpha = strength;
    if (material(context, 'clouds', cells, region, texture, turn)) context.fillRect(...area);
  }
  context.globalAlpha = 1;
  for (const room of rooms) paintFloor(context, region, room, texture);
  for (const id of new Set([...rooms.map(({ wall }) => wall), ...walls.map((line) => line.material)])) paintWalls(context, region, id, rooms, walls, texture);
  paintOpenings(context, region, rooms, texture);
  for (const part of parts) if (part.kind === 'object') paintObject(context, region, part, texture);
  for (const part of parts) if (part.kind === 'label') paintLabel(context, region, part, texture);
  inPixels(context);
}
