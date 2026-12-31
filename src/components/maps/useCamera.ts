/**
 * The moving part of every map (plan 09, building plan 3; plan
 * 20261224_plan_map_drawing.md, step 6): dragging, pinch, wheel, keys and
 * buttons change the camera, and at most once per picture of the screen
 * `draw` runs. React renders nothing while the map moves. In the editor one
 * finger, the pen or the left button belong to its tool; two fingers, the
 * middle button and the space key move the map.
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Point } from '../../lib/maps/grid';
import type { MapSize, MapView } from '../../lib/maps/tiles';
import { between, covered, fitView, follow, framed, holdView, panBy, pinch, resized, reveal, startView, toMap, zoomAt, ZOOM_STEP, type CameraSize } from '../../lib/maps/view/camera';
import { reducedMotion } from '../../lib/ui/motion';

const GLIDE_MS = 260;
/** Room beside the map for its sheet of parchment (`SHEET_RIM`, draw.ts), on wide and on narrow screens */
const RIM_PX = { wide: 40, narrow: 12 } as const;
const NARROW_PX = 640;
/** Figures in the fog arrive after the map and may make it larger; until then and before anybody moved it, the whole of it is shown again */
const ARRIVES_MS = 4000;
/** A pointer that moved less still clicks */
const CLICK_PX = 5;
const KEY_PAN_PX = 90;
/** Phones have three pixels for one of the page; more show nothing more */
const PIXEL_RATIO_MAX = 3;
const NO_START: Point = { x: 0, y: 0 };
/** What a step of the wheel is worth when the browser counts lines or pages */
const WHEEL_LINE_PX = 32;
const WHEEL_PAGE_PX = 400;

export interface MapControls {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  /** Brings a point of the map into view, with room for what stands beside it, and never smaller than `least` */
  show: (point: Point, room?: Partial<Room>, least?: number) => void;
  /** Like `show` right after the map opened: does nothing once somebody moved the map */
  arrive: (point: Point, room?: Partial<Room>) => void;
  /** Laid out anew (the numbers in `size` changed): what stood at `from` now stands at `to` and stays on its place of the screen */
  follow: (from: Point, to: Point) => void;
  /** Shows an area of the map as large as it fits, with what lies around it; `glide`: on the way there from what was shown */
  frame: (area: MapSize & Point, glide: boolean) => void;
  /** A window covers this many pixels at the bottom; 0 when it is gone */
  cover: (below: number) => void;
  /** The point of the map under a point of the window; without one the middle of the view. Beside the map it is null, unless `beside` asks for it too. */
  pointAt: (at?: { clientX: number; clientY: number }, beside?: boolean) => Point | null;
  /** Tells every picture of the screen what it shows, at once if there was one; returns how to stop */
  watch: (listen: (view: MapView) => void) => () => void;
}

interface Room {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const ROOM: Room = { left: 80, top: 80, right: 80, bottom: 120 };

export interface Frame {
  view: MapView;
  /** Where a glide ends, otherwise the view itself */
  target: MapView;
  /** Pixels of the canvas for one of the page */
  ratio: number;
  /** The scale is another one than last time */
  zoomed: boolean;
}

/** What shows the map; made when the map opens */
export interface MapSurface {
  draw: (frame: Frame) => void;
  close: () => void;
}

/** A tool that draws on the map; points may lie beside it */
export interface MapTool {
  /** False leaves the pointer to the camera */
  down: (point: Point, event: PointerEvent) => boolean;
  move: (points: Point[], event: PointerEvent) => void;
  up: () => void;
  /** A second finger came: they move the map */
  cancel: () => void;
  /** The pointer above the map without a pressed button; null when it left */
  hover: (point: Point | null) => void;
  /** True when the key is used */
  key: (event: KeyboardEvent) => boolean;
}

/** What the camera moves over */
export interface CameraField {
  /** The camera starts anew with another one */
  id: string | CameraSize;
  /** May be one object whose numbers change (the family tree); `follow` then says so */
  size: CameraSize;
  /** Where its corner lies: when a map with fog grows to the left, what is seen stays on its spot */
  start?: Point;
  /** Between fog the whole of it is shown first: it is mostly small, and its edge says where it ends */
  fog?: object | null;
}

export function useCamera(field: CameraField, root: RefObject<HTMLDivElement | null>, open: (request: () => void) => MapSurface | null, tool?: RefObject<MapTool | null>): { controls: MapControls; percent: number } {
  const [percent, setPercent] = useState(100);
  const opening = useRef(open);
  opening.current = open;
  const move = useRef<((change: (view: MapView) => MapView, glide: boolean) => void) | null>(null);
  const find = useRef<MapControls['pointAt']>(() => null);
  const untouched = useRef<() => boolean>(() => false);
  const now = useRef(field);
  const shown = useRef<MapView | null>(null);
  const watching = useRef(new Set<(view: MapView) => void>());
  const inFog = useRef(false);
  inFog.current = Boolean(field.fog);
  /** Runs with the field as it was before */
  const grown = useRef<((before: CameraField) => void) | null>(null);
  const { id, size: area, start: { x: startX, y: startY } = NO_START } = field;

  useEffect(() => {
    const before = now.current;
    // The size as it came: it may bring limits of its own for the scale
    now.current = { id, size: area, start: { x: startX, y: startY } };
    if (before.id === id) grown.current?.(before);
  }, [id, area, startX, startY]);

  useEffect(() => {
    const box = root.current;
    if (!box) return;
    let frame = 0;
    const request = () => {
      // The surface may ask while it opens, before `draw` stands
      if (frame === 0) frame = requestAnimationFrame((now) => draw(now));
    };
    const surface = opening.current(request);
    if (!surface) return;
    const screen = () => ({ width: Math.max(1, box.clientWidth), height: Math.max(1, box.clientHeight), rim: box.clientWidth < NARROW_PX ? RIM_PX.narrow : RIM_PX.wide });
    const ratio = () => Math.min(PIXEL_RATIO_MAX, window.devicePixelRatio || 1);
    let size = now.current.size;
    let view = inFog.current ? fitView(size, screen()) : startView(size, screen());
    let glide: { from: MapView; to: MapView; start: number } | null = null;
    let scale = 0;
    const opened = performance.now();
    let touched = false;
    untouched.current = () => !touched;

    const draw = (now: number) => {
      frame = 0;
      if (glide) {
        const part = (now - glide.start) / GLIDE_MS;
        view = between(glide.from, glide.to, Math.max(0, part));
        if (part >= 1) glide = null;
        else request();
      }
      const zoomed = view.scale !== scale;
      if (zoomed) {
        scale = view.scale;
        setPercent(Math.round(scale * 100));
      }
      surface.draw({ view, target: glide?.to ?? view, ratio: ratio(), zoomed });
      shown.current = view;
      for (const listen of watching.current) listen(view);
    };
    const change = (next: (view: MapView) => MapView, smooth: boolean) => {
      const to = next(glide?.to ?? view);
      if (smooth && !reducedMotion()) glide = { from: view, to, start: performance.now() };
      else {
        glide = null;
        view = to;
      }
      request();
    };
    move.current = (next, smooth) => {
      touched = true;
      change(next, smooth);
    };
    grown.current = ({ size: before, start = NO_START }) => {
      const next = now.current;
      const [dx, dy] = [start.x - (next.start?.x ?? 0), start.y - (next.start?.y ?? 0)];
      size = next.size;
      if (dx === 0 && dy === 0 && before.width === size.width && before.height === size.height) return;
      if (inFog.current && !touched && performance.now() - opened < ARRIVES_MS) return change(() => fitView(size, screen()), false);
      // From the target of a glide, whose start counts from the old corner
      change((view) => holdView(size, { ...view, x: view.x + dx, y: view.y + dy }), false);
    };

    const at = (event: { clientX: number; clientY: number }): Point => {
      const rect = box.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    find.current = (pointer, beside = false) => {
      const point = toMap(view, pointer ? at(pointer) : { x: view.width / 2, y: view.height / 2 });
      return beside || (point.x >= 0 && point.y >= 0 && point.x <= size.width && point.y <= size.height) ? point : null;
    };
    const fingers = new Map<number, Point>();
    let dragged = false;
    let from: Point | null = null;
    /** The pointer that draws */
    let drawing: number | null = null;
    let space = false;
    const onPanel = (event: Event) => event.target instanceof Element && event.target.closest('[data-map-panel]') !== null;
    /** Figures are dragged themselves: always with the mouse, with a finger only once they are chosen */
    const onHeld = (event: PointerEvent) => {
      const hold = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-map-hold]')?.dataset.mapHold : undefined;
      return hold !== undefined && (hold === 'all' || event.pointerType !== 'touch');
    };
    const down = (event: PointerEvent) => {
      const middle = event.button === 1 && tool !== undefined;
      if ((event.button !== 0 && !middle) || onPanel(event) || (!middle && onHeld(event))) return;
      // The middle button would scroll the page
      if (middle) event.preventDefault();
      touched = true;
      if (glide) change(() => view, false);
      fingers.set(event.pointerId, at(event));
      if (fingers.size === 1) {
        dragged = false;
        from = at(event);
        if (!middle && !space && tool?.current?.down(toMap(view, at(event)), event)) {
          drawing = event.pointerId;
          box.setPointerCapture(event.pointerId);
          request();
        }
      } else if (drawing !== null) {
        drawing = null;
        tool?.current?.cancel();
        request();
      }
    };
    const moved = (event: PointerEvent) => {
      const before = fingers.get(event.pointerId);
      if (!before) {
        if (event.pointerType !== 'touch') tool?.current?.hover(onPanel(event) ? null : toMap(view, at(event)));
        return;
      }
      const now = at(event);
      if (drawing === event.pointerId) {
        fingers.set(event.pointerId, now);
        const between = event.getCoalescedEvents?.() ?? [];
        tool?.current?.move((between.length > 0 ? between : [event]).map((step) => toMap(view, at(step))), event);
        return;
      }
      if (!dragged && fingers.size === 1 && from && Math.hypot(now.x - from.x, now.y - from.y) < CLICK_PX) return;
      if (!dragged) {
        dragged = true;
        box.dataset.dragging = 'true';
      }
      // From now on the pointer belongs to the map, also outside of it
      if (!box.hasPointerCapture(event.pointerId)) box.setPointerCapture(event.pointerId);
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
      fingers.set(event.pointerId, now);
      change((view) => (other ? pinch(size, view, [before, other], [now, other]) : panBy(size, view, now.x - before.x, now.y - before.y)), false);
    };
    const up = (event: PointerEvent) => {
      fingers.delete(event.pointerId);
      if (fingers.size === 0) delete box.dataset.dragging;
      if (drawing !== event.pointerId) return;
      drawing = null;
      if (event.type === 'pointerup') tool?.current?.up();
      else tool?.current?.cancel();
      request();
    };
    // The click after a drag belongs to the drag, not to the place under it
    const click = (event: MouseEvent) => {
      if (!dragged || event.detail === 0) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const wheel = (event: WheelEvent) => {
      if (onPanel(event)) return;
      event.preventDefault();
      touched = true;
      const px = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PX : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? WHEEL_PAGE_PX : 1);
      // Two fingers on a touchpad arrive as a wheel with Ctrl and in small steps
      const factor = Math.exp(-Math.max(-300, Math.min(300, px)) * (event.ctrlKey ? 0.01 : 0.0016));
      change((view) => zoomAt(size, view, at(event), factor), false);
    };
    const middle = (view: MapView): Point => ({ x: view.width / 2, y: view.height / 2 });
    const key = (event: KeyboardEvent) => {
      if (event.target !== box || event.ctrlKey || event.metaKey || event.altKey) return;
      if (tool && event.key === ' ') {
        event.preventDefault();
        space = true;
        return;
      }
      if (tool?.current?.key(event)) return event.preventDefault();
      const pan = (dx: number, dy: number) => () => change((view) => panBy(size, view, dx, dy), true);
      const zoom = (factor: number) => () => change((view) => zoomAt(size, view, middle(view), factor), true);
      const keys: Partial<Record<string, () => void>> = {
        ArrowLeft: pan(KEY_PAN_PX, 0),
        ArrowRight: pan(-KEY_PAN_PX, 0),
        ArrowUp: pan(0, KEY_PAN_PX),
        ArrowDown: pan(0, -KEY_PAN_PX),
        '+': zoom(ZOOM_STEP),
        '=': zoom(ZOOM_STEP),
        '-': zoom(1 / ZOOM_STEP),
        '0': () => change((view) => fitView(size, view), true),
      };
      const run = keys[event.key];
      if (!run) return;
      event.preventDefault();
      touched = true;
      run();
    };
    // Focusing a name outside the screen must not scroll the box away under the canvas
    const hold = () => box.scrollTo(0, 0);
    const watch = new ResizeObserver(() => change((view) => resized(size, view, screen()), false));

    const stop = new AbortController();
    const { signal } = stop;
    box.addEventListener('pointerdown', down, { signal });
    box.addEventListener('pointermove', moved, { signal });
    box.addEventListener('pointerup', up, { signal });
    box.addEventListener('pointercancel', up, { signal });
    box.addEventListener('pointerleave', () => tool?.current?.hover(null), { signal });
    box.addEventListener('click', click, { signal, capture: true });
    box.addEventListener('wheel', wheel, { signal, passive: false });
    box.addEventListener('keydown', key, { signal });
    window.addEventListener('keyup', (event) => event.key === ' ' && (space = false), { signal });
    window.addEventListener('blur', () => (space = false), { signal });
    box.addEventListener('scroll', hold, { signal });
    watch.observe(box);
    request();
    return () => {
      stop.abort();
      watch.disconnect();
      cancelAnimationFrame(frame);
      surface.close();
      move.current = null;
      grown.current = null;
      find.current = () => null;
    };
  }, [id, root, tool]);

  // The same object for good, so that what stands on the map isn't rendered with every step of the zoom
  const controls = useMemo((): MapControls => {
    const zoom = (factor: number) => move.current?.((view) => zoomAt(now.current.size, view, { x: view.width / 2, y: view.height / 2 }, factor), true);
    return {
      zoomIn: () => zoom(ZOOM_STEP),
      zoomOut: () => zoom(1 / ZOOM_STEP),
      fit: () => move.current?.((view) => fitView(now.current.size, view), true),
      show: (point, room, least) => move.current?.((view) => reveal(now.current.size, view, point, { ...ROOM, ...room }, least), true),
      arrive: (point, room) => {
        if (untouched.current()) move.current?.((view) => reveal(now.current.size, view, point, { ...ROOM, ...room }), false);
      },
      follow: (from, to) => move.current?.((view) => follow(now.current.size, view, from, to), false),
      frame: (area, glide) => move.current?.((view) => framed(now.current.size, view, area), glide),
      cover: (below) => move.current?.((view) => covered(now.current.size, view, below), true),
      pointAt: (at, beside) => find.current(at, beside),
      watch: (listen) => {
        watching.current.add(listen);
        if (shown.current) listen(shown.current);
        return () => watching.current.delete(listen);
      },
    };
  }, []);
  return { controls, percent };
}
