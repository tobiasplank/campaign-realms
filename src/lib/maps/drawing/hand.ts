/**
 * What the drawing tools do with a pointer, a pen or the keys (plan
 * 20261224_plan_map_drawing.md, step 6). It knows neither screen nor storage:
 * points come in as cells, a draft shows what is being drawn, and only what is
 * finished goes out as parts. So the keyboard draws exactly what a hand does.
 */
import { rebased } from './fields';
import { isFlat, naturalSize, objectOf } from './objects';
import type { CellPoint, Outline } from './outline';
import { DRAWING_LIMITS, type AreaPart, type DrawingPart, type LabelPart, type LinePart, type ObjectPart, type PlacePart, type RoomOpening, type RoomPart, type StrokePart } from './parts';
import { placesOf } from './places';
import { rubOut } from './rub';
import { boundsOf, cornersOf, fullTurn, gripsOf, isThing, moved, nearestWall, openingSpot, oval, pickAt, polygon, rectangle, reshaped, simplified, snapped, WALL_WIDTH, withOpening, type Grip, type Picked } from './shapes';

export const TOOLS = ['select', 'ground', 'water', 'path', 'room', 'wall', 'door', 'object', 'label', 'place', 'erase'] as const;
export type ToolName = (typeof TOOLS)[number];
export const ROOM_SHAPES = ['rectangle', 'circle', 'oval', 'polygon', 'free'] as const;

export interface ToolOptions {
  ground: { way: 'brush' | 'free'; material: string; width: number; opacity: number; soft: number };
  water: { way: 'river' | 'lake'; material: string; width: number };
  path: { line: 'road' | 'path'; material: string; width: number };
  room: { shape: (typeof ROOM_SHAPES)[number]; wall: string; floor: string; /** Percent */ decay: number };
  wall: { material: string };
  door: { kind: RoomOpening['kind'] };
  object: { asset: string; /** Percent of its real size */ size: number; turn: number; /** Trees and rocks lie another way each time */ vary: boolean };
  label: { text: string; /** Percent of the size of place names */ size: number; turn: number };
  /** Node of the world register that is put next */
  place: { nodeId: string | null };
  erase: { width: number; soft: number };
  /** Corners, doors and moved things lie on the lines of the grid */
  snap: boolean;
  /** The same for objects and text, which mostly stand anywhere */
  snapObjects: boolean;
}

export const FIRST_OPTIONS: ToolOptions = {
  ground: { way: 'brush', material: 'earth@1', width: 3, opacity: 90, soft: 40 },
  water: { way: 'river', material: 'water@1', width: 3 },
  path: { line: 'path', material: 'earth@1', width: 1.5 },
  room: { shape: 'rectangle', wall: 'stone@1', floor: 'planks@1', decay: 0 },
  wall: { material: 'stone@1' },
  door: { kind: 'door' },
  object: { asset: 'table@1', size: 100, turn: 0, vary: true },
  label: { text: '', size: 100, turn: 0 },
  place: { nodeId: null },
  erase: { width: 2, soft: 20 },
  snap: true,
  snapObjects: false,
};

export const OPENING_WIDTH: Record<RoomOpening['kind'], number> = { door: 1, gate: 2, window: 1, passage: 1 };

/** What is being drawn and not stored yet */
export interface Draft {
  /** Painted as if they were there already, instead of the stored ones with the same id */
  parts: readonly DrawingPart[];
  /** Stored parts that would be gone */
  without: readonly string[];
  outline: Outline | null;
  /** Set corners and the way to the next one */
  way: readonly CellPoint[];
  ring: (CellPoint & { width: number }) | null;
  opening: { outline: Outline; opening: RoomOpening } | null;
  /** How far a stored part is being moved as a whole; null when it changes its shape */
  by: CellPoint | null;
  /** An object, text or place that would stand here */
  ghost: ObjectPart | LabelPart | PlacePart | null;
  /** Cells, for the label beside it */
  measure: { width: number; height: number } | { length: number } | null;
}
export const NO_DRAFT: Draft = { parts: [], without: [], outline: null, way: [], ring: null, opening: null, by: null, ghost: null, measure: null };

export interface HandNeeds {
  tool: () => ToolName;
  options: () => ToolOptions;
  parts: () => readonly DrawingPart[];
  /** Somebody else holds the part right now; it isn't pulled at, rubbed out or given doors */
  taken: (id: string) => boolean;
  /** What is picked at the moment */
  chosen: () => Picked | null;
  /** How near counts as "on it", in cells */
  reach: () => number;
  /** How many cells one pixel of the page is */
  pixel: () => number;
  /** Metres a cell is long */
  metres: () => number;
  /** Cells the names of places are high */
  nameSize: () => number;
  /** Null for a place the reader can't open */
  nameOf: (nodeId: string) => string | null;
  /** From 0 to 1 */
  random: () => number;
  /** The nearest corner of the grid */
  onGrid: (point: CellPoint) => CellPoint;
  id: () => string;
  /** Stores a finished step */
  done: (changed: readonly DrawingPart[], removed: readonly string[]) => void;
  picked: (picked: Picked | null) => void;
  /** The draft is another one */
  drawn: () => void;
  /** A part can't be rubbed out any more */
  full: () => void;
}

export interface Hand {
  draft: () => Draft;
  /** Whether something is begun that isn't stored before it is finished */
  begun: () => boolean;
  /** False when the tool has no use for the point */
  down: (point: CellPoint) => boolean;
  move: (points: readonly CellPoint[]) => void;
  up: () => void;
  hover: (point: CellPoint | null) => void;
  /** The options changed under a resting pointer */
  again: () => void;
  /** Drops what is being drawn; true when there was something */
  cancel: () => boolean;
  /** Ends a wall or polygon at its last corner; true when there was one */
  finish: () => boolean;
  /** Before another tool or the end: a wall or polygon that is one already is stored, everything else dropped */
  leave: () => void;
  /** Takes back the last corner; true when there was one */
  back: () => boolean;
}

/** Less than the lumps of a stroke, so simplifying it isn't seen */
const HAND_REACH = 0.015;
/** Degrees an object is turned by when it lies on the grid */
const TURN_STEP = 15;
const FREE_REACH = 0.06;
/** Stands anywhere and moves with its middle */
const isLoose = (part: DrawingPart): part is ObjectPart | LabelPart | PlacePart => isThing(part) || part.kind === 'place';
const ERASER_POINTS = 200;

export function openHand(needs: HandNeeds): Hand {
  let draft: Draft = NO_DRAFT;
  /** The way of the hand while it is pressed */
  let way: CellPoint[] = [];
  /** Corners set one by one */
  let corners: CellPoint[] = [];
  let holds: DrawingPart | null = null;
  /** Where the held part is pulled; null moves it as a whole */
  let grip: Grip | null = null;
  let pressed = false;
  /** How the next tree or rock is turned */
  let chance = needs.random();
  let over: CellPoint | null = null;

  const show = (next: Partial<Draft>) => {
    draft = { ...NO_DRAFT, ...next };
    needs.drawn();
  };
  const isPlacing = (): boolean => needs.tool() === 'object' || needs.tool() === 'label' || needs.tool() === 'place';
  const onGrid = (): boolean => (isPlacing() || (holds && isLoose(holds)) ? needs.options().snapObjects : needs.options().snap);
  const placed = (point: CellPoint): CellPoint => (onGrid() ? needs.onGrid(point) : snapped(point, 0.01));
  const base = () => ({ id: needs.id(), order: Math.min(DRAWING_LIMITS.order, needs.parts().reduce((top, part) => Math.max(top, part.order + 1), 0)) });
  let mark = { id: '', order: 0 };

  const ringOf = (point: CellPoint): Draft['ring'] => {
    const [tool, options] = [needs.tool(), needs.options()];
    const width = tool === 'ground' && options.ground.way === 'brush' ? options.ground.width : tool === 'path' ? options.path.width : tool === 'water' && options.water.way === 'river' ? options.water.width : tool === 'erase' ? options.erase.width : null;
    return width === null ? null : { ...point, width };
  };
  const byCorners = (): boolean => needs.tool() === 'wall' || (needs.tool() === 'room' && needs.options().room.shape === 'polygon');
  const byHand = (): boolean => (needs.tool() === 'ground' && needs.options().ground.way === 'free') || (needs.tool() === 'water' && needs.options().water.way === 'lake') || (needs.tool() === 'room' && needs.options().room.shape === 'free');

  const roomWith = (outline: Outline): RoomPart => {
    const { wall, floor, decay } = needs.options().room;
    return { ...mark, kind: 'room', name: '', outline, wall, floor, decay, openings: [] };
  };
  /** The stroke or path of the hand so far */
  const strokeOf = (points: CellPoint[]): StrokePart | LinePart => {
    const { ground, path, water } = needs.options();
    const line = needs.tool() === 'path' ? path : needs.tool() === 'water' ? { ...water, line: 'river' as const } : null;
    if (line) return { ...mark, kind: 'line', line: line.line, material: line.material, width: line.width, points: points.length > 1 ? points : [points[0], { x: points[0].x + 0.01, y: points[0].y }] };
    return { ...mark, kind: 'stroke', material: ground.material, points, width: ground.width, opacity: ground.opacity, soft: ground.soft };
  };
  const shapeOf = (from: CellPoint, to: CellPoint): Outline | null => {
    const { shape } = needs.options().room;
    return shape === 'rectangle' ? rectangle(from, to) : oval(from, to, shape === 'circle');
  };
  const measured = (outline: Outline | null): Draft['measure'] => {
    if (!outline) return null;
    if (outline.shape === 'oval') return { width: outline.width, height: outline.height };
    const [xs, ys] = [outline.corners.map(({ x }) => x), outline.corners.map(({ y }) => y)];
    return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  };
  const rubbed = () => {
    const { width, soft } = needs.options().erase;
    const cut = { points: simplified(way, HAND_REACH, ERASER_POINTS), width, soft };
    const [xs, ys] = [way.map(({ x }) => x), way.map(({ y }) => y)];
    const [left, right, top, bottom] = [Math.min(...xs) - width, Math.max(...xs) + width, Math.min(...ys) - width, Math.max(...ys) + width];
    const [parts, without]: [DrawingPart[], string[]] = [[], []];
    let full = false;
    for (const part of needs.parts()) {
      if ((part.kind !== 'stroke' && part.kind !== 'area') || part.locked || needs.taken(part.id)) continue;
      const bounds = boundsOf(part);
      if (bounds.left > right || bounds.right < left || bounds.top > bottom || bounds.bottom < top) continue;
      const rest = rubOut<StrokePart | AreaPart>(part, cut);
      if (rest === 'full') full = true;
      else if (rest === null) without.push(part.id);
      else if (rest !== part) parts.push(rest);
    }
    return { parts, without, full };
  };
  const openingAt = (point: CellPoint): { room: RoomPart; opening: RoomOpening } | null => {
    const { door, snap } = needs.options();
    const rooms = needs.parts().filter((part): part is RoomPart => part.kind === 'room' && !part.locked && !needs.taken(part.id));
    const hit = nearestWall(rooms, point, Math.max(needs.reach(), WALL_WIDTH));
    const at = hit && openingSpot(hit, OPENING_WIDTH[door.kind], snap ? 0.5 : null);
    if (!hit || at === null || hit.room.openings.length >= DRAWING_LIMITS.openings) return null;
    return { room: hit.room, opening: { id: mark.id || needs.id(), kind: door.kind, wall: hit.wall, at, width: OPENING_WIDTH[door.kind] } };
  };

  const objectAt = (point: CellPoint): ObjectPart | null => {
    const { asset, size, turn, vary } = needs.options().object;
    const object = objectOf(asset);
    if (!object) return null;
    const { width, height } = naturalSize(object, needs.metres());
    const { x, y } = placed(point);
    return { ...mark, kind: 'object', asset, x, y, width: (width * size) / 100, height: (height * size) / 100, turn: fullTurn(turn + (vary && object.natural ? Math.round(chance * 360) : 0)) };
  };
  const labelAt = (point: CellPoint): LabelPart | null => {
    const { size, turn, text: written } = needs.options().label;
    const text = written.trim();
    return text === '' ? null : { ...mark, kind: 'label', text, ...placed(point), size: (needs.nameSize() * size) / 100, turn };
  };
  /** A place stands on a map once, so one that is there moves */
  const placeAt = (point: CellPoint): PlacePart | null => {
    const { nodeId } = needs.options().place;
    if (nodeId === null) return null;
    const there = placesOf(needs.parts()).find((part) => part.nodeId === nodeId);
    if (there && needs.taken(there.id)) return null;
    return { ...(there ?? { ...mark, kind: 'place', nodeId }), ...placed(point) };
  };
  const ghostAt = (point: CellPoint) => (needs.tool() === 'object' ? objectAt(point) : needs.tool() === 'label' ? labelAt(point) : placeAt(point));
  /** Rugs go under the furniture that is there already */
  const orderOf = (object: ObjectPart): number => {
    const standing = isFlat(object.asset) ? needs.parts().filter((part) => part.kind === 'object' && !isFlat(part.asset)) : [];
    return standing.length === 0 ? object.order : Math.max(-DRAWING_LIMITS.order, Math.min(...standing.map(({ order }) => order)) - 1);
  };

  const reset = () => {
    [way, corners, holds, grip, pressed] = [[], [], null, null, false];
    mark = { id: '', order: 0 };
  };
  const stored = (changed: readonly DrawingPart[], removed: readonly string[] = []) => {
    reset();
    draft = NO_DRAFT;
    if (changed.length > 0 || removed.length > 0) needs.done(changed, removed);
    needs.drawn();
  };

  const showCorners = (next: CellPoint | null) => {
    const last = corners.at(-1);
    const measure = next && last ? { length: Math.hypot(next.x - last.x, next.y - last.y) } : null;
    show({ way: next ? [...corners, next] : corners, measure });
  };
  const finish = (): boolean => {
    if (corners.length === 0) return false;
    const { wall } = needs.options();
    if (needs.tool() === 'wall') {
      if (corners.length < 2) cancel();
      else stored([{ ...mark, kind: 'line', line: 'wall', material: wall.material, points: corners, width: WALL_WIDTH }]);
      return true;
    }
    const outline = polygon(corners);
    if (outline) stored([roomWith(outline)]);
    else cancel();
    return true;
  };
  const setCorner = (point: CellPoint) => {
    const next = placed(point);
    const same = (other: CellPoint | undefined) => other !== undefined && Math.hypot(other.x - point.x, other.y - point.y) <= Math.max(needs.reach(), needs.options().snap ? 0.3 : 0);
    if (corners.length > 0 && (same(corners.at(-1)) || (corners.length > 2 && same(corners[0])))) {
      // Back at the start a wall closes, a polygon does so by itself
      if (needs.tool() === 'wall' && !same(corners.at(-1))) corners.push(corners[0]);
      finish();
      return;
    }
    if (corners.length === 0) mark = base();
    if (corners.length < DRAWING_LIMITS.points) corners.push(next);
    showCorners(null);
  };
  function cancel(): boolean {
    const had = pressed || corners.length > 0;
    reset();
    show({});
    return had;
  }

  const down = (point: CellPoint): boolean => {
    const tool = needs.tool();
    if (tool === 'select') {
      const picked = pickAt(needs.parts(), point, needs.reach(), { of: needs.nameOf, size: needs.nameSize() });
      const chosen = needs.chosen();
      const part = chosen && !chosen.opening ? needs.parts().find(({ id }) => id === chosen.id) : undefined;
      // A door in the middle of a wall is picked; the corners still pull that wall
      const near = part && gripsOf(part, needs.pixel()).find((spot) => Math.hypot(spot.x - point.x, spot.y - point.y) <= 1.3 * needs.reach() && !(isThing(part) && Math.hypot(part.x - point.x, part.y - point.y) < Math.hypot(spot.x - point.x, spot.y - point.y)) && !(picked?.opening && 'across' in spot && (spot.across === 0 || spot.down === 0)));
      if (part && near) {
        [holds, grip, pressed, way] = [part, near, true, [point]];
        return true;
      }
      needs.picked(picked);
      if (!picked) return false;
      const found = needs.parts().find(({ id }) => id === picked.id) ?? null;
      holds = picked.opening || found?.locked || needs.taken(picked.id) ? null : found;
    } else if (byCorners()) {
      setCorner(point);
      return true;
    } else if (tool === 'door') {
      const spot = openingAt(point);
      if (spot) stored([withOpening(spot.room, spot.opening)]);
      return true;
    } else mark = base();
    pressed = true;
    way = [tool === 'room' && !byHand() ? placed(point) : point];
    if (tool !== 'select') move([]);
    return true;
  };

  const move = (points: readonly CellPoint[]): void => {
    if (!pressed) return hover(points.at(-1) ?? null);
    const tool = needs.tool();
    const [from, to] = [way[0], points.at(-1) ?? way[way.length - 1]];
    if (tool === 'select') {
      if (!holds) return;
      if (grip) {
        // The hand rarely starts in the middle of the grip
        const pull = { x: grip.x + to.x - from.x, y: grip.y + to.y - from.y };
        // The size and turn of an object have steps of their own
        const part = reshaped(holds, grip, isThing(holds) ? pull : placed(pull), onGrid() ? TURN_STEP : null);
        if (!part) return;
        if (isThing(part)) return show({ parts: [part], outline: { shape: 'corners', corners: cornersOf(part) }, measure: 'turns' in grip || part.kind === 'label' ? null : { width: part.width, height: part.height } });
        const outline = 'outline' in part ? part.outline : null;
        show({ parts: [part], outline, measure: measured(outline) });
        return;
      }
      // A thing lies on the grid with its middle, everything else keeps its distance to it
      const spot = isLoose(holds) ? placed({ x: holds.x + to.x - from.x, y: holds.y + to.y - from.y }) : null;
      const by = spot && isLoose(holds) ? { x: spot.x - holds.x, y: spot.y - holds.y } : placed({ x: to.x - from.x, y: to.y - from.y });
      show(by.x === 0 && by.y === 0 ? {} : { parts: [moved(holds, by.x, by.y)], by });
      return;
    }
    if (tool === 'room' && !byHand()) {
      if (points.length === 0) return;
      const outline = shapeOf(from, placed(to));
      show({ outline, measure: measured(outline) });
      return;
    }
    if (isPlacing()) return show({ ghost: ghostAt(to) });
    const width = ringOf(to)?.width ?? 1;
    for (const point of points) {
      const last = way[way.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= Math.max(0.02, width * 0.04)) way.push(point);
    }
    if (byHand()) show({ way: [...way, way[0]] });
    else if (tool === 'erase') show({ ...rubbed(), ring: ringOf(to) });
    else {
      // A long way without a pause becomes several strokes, as many points as one may have
      if (way.length >= DRAWING_LIMITS.points) {
        const part = strokeOf(simplified(way, HAND_REACH, DRAWING_LIMITS.points));
        needs.done([part], []);
        [way, mark] = [[way[way.length - 1]], base()];
      }
      show({ parts: [strokeOf([...way])], ring: ringOf(to) });
    }
  };

  const up = (): void => {
    if (!pressed) return;
    const tool = needs.tool();
    if (tool === 'erase') {
      const { parts, without, full } = rubbed();
      if (full) needs.full();
      stored(parts, without);
    } else if (byHand()) {
      const outline = polygon(simplified(way, FREE_REACH, 300));
      const { material, soft } = tool === 'water' ? { ...needs.options().water, soft: 0 } : needs.options().ground;
      stored(outline ? [tool === 'room' ? roomWith(outline) : { ...mark, kind: 'area', material, outline, soft }] : []);
    } else if (tool === 'room') stored(draft.outline ? [roomWith(draft.outline)] : []);
    else if (tool === 'select') {
      const was = holds;
      // Somebody may have stored something else of it meanwhile, or deleted it
      stored(draft.parts.flatMap((part) => needs.parts().flatMap((now) => (now.id === part.id ? [was ? rebased(was, part, now) : part] : []))));
    }
    else if (isPlacing()) {
      const { ghost } = draft;
      chance = needs.random();
      stored(ghost ? [{ ...ghost, ...(ghost.kind === 'object' ? { order: orderOf(ghost) } : {}) }] : []);
    }
    else stored([strokeOf(simplified(way, HAND_REACH, DRAWING_LIMITS.points))]);
  };

  const hover = (point: CellPoint | null): void => {
    over = point;
    if (pressed) return;
    if (corners.length > 0) return showCorners(point && placed(point));
    if (!point) return show({});
    if (needs.tool() === 'door') {
      const spot = openingAt(point);
      return show({ opening: spot && { outline: spot.room.outline, opening: spot.opening } });
    }
    show(isPlacing() ? { ghost: ghostAt(point) } : { ring: ringOf(point) });
  };

  return {
    draft: () => draft,
    // Pressing to pick something changes nothing yet
    begun: () => corners.length > 0 || (pressed && (needs.tool() !== 'select' || draft.parts.length > 0)),
    down,
    move,
    up,
    hover,
    again: () => over && hover(over),
    cancel,
    finish,
    leave: () => void (finish() || cancel()),
    back: () => {
      if (corners.length === 0) return false;
      corners.pop();
      if (corners.length === 0) cancel();
      else showCorners(null);
      return true;
    },
  };
}
