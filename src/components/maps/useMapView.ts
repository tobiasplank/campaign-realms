/**
 * The moving part of a map view (plan 09, building plan 3): dragging, pinch,
 * wheel, keys and buttons change the camera, and at most once per picture of
 * the screen the canvas is drawn and the layer with the names follows. React
 * renders nothing while the map moves.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Point } from '../../lib/maps/grid';
import type { MapPicture } from '../../lib/maps/map';
import type { MapView } from '../../lib/maps/tiles';
import { besidePoint, between, covered, fitView, panBy, pinch, resized, reveal, startView, toMap, toScreen, zoomAt, ZOOM_STEP } from '../../lib/maps/view/camera';
import { drawMap, neededTiles, type SheetPictures } from '../../lib/maps/view/draw';
import { openTilePictures, type TilePictures } from '../../lib/maps/view/tilePictures';
import { reducedMotion } from '../../lib/ui/motion';

const GLIDE_MS = 260;
/** Room beside the map for its sheet of parchment (`SHEET_RIM`, draw.ts), on wide and on narrow screens */
const RIM_PX = { wide: 40, narrow: 12 } as const;
const NARROW_PX = 640;
/** A pointer that moved less still clicks */
const CLICK_PX = 5;
const KEY_PAN_PX = 90;
/** Phones have three pixels for one of the page; more show nothing more */
const PIXEL_RATIO_MAX = 3;
/** Open tiles kept, about 1 MB each */
const TILES_KEPT = { fine: 180, coarse: 80 } as const;
/** What a step of the wheel is worth when the browser counts lines or pages */
const WHEEL_LINE_PX = 32;
const WHEEL_PAGE_PX = 400;

export interface MapControls {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  /** Brings a point of the map into view, with room for what stands beside it */
  show: (point: Point, room?: Partial<Room>) => void;
  /** A window covers this many pixels at the bottom; 0 when it is gone */
  cover: (below: number) => void;
  /** The point of the map under a point of the window; without one the middle of the view. Null beside the map. */
  pointAt: (at?: { clientX: number; clientY: number }) => Point | null;
}

interface Room {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** Between the window beside a place and the rim of the map or the name */
const WINDOW_RIM = 12;
const WINDOW_GAP = 16;
const ROOM: Room = { left: 80, top: 80, right: 80, bottom: 120 };

interface Refs {
  root: RefObject<HTMLDivElement | null>;
  canvas: RefObject<HTMLCanvasElement | null>;
  /** Stands over the canvas; its variable `--scale` places what lies on the map */
  layer: RefObject<HTMLDivElement | null>;
}

export function useMapView(picture: MapPicture, { root, canvas, layer }: Refs, onMove: (view: MapView, zoomed: boolean) => void): { controls: MapControls; percent: number; loading: boolean; problem: boolean } {
  const [percent, setPercent] = useState(100);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState(false);
  const moving = useRef(onMove);
  moving.current = onMove;
  const move = useRef<((change: (view: MapView) => MapView, glide: boolean) => void) | null>(null);
  const find = useRef<MapControls['pointAt']>(() => null);

  useEffect(() => {
    const [box, surface, names] = [root.current, canvas.current, layer.current];
    if (!box || !surface || !names) return;
    setProblem(false);
    setLoading(false);
    const screen = () => ({ width: Math.max(1, box.clientWidth), height: Math.max(1, box.clientHeight), rim: box.clientWidth < NARROW_PX ? RIM_PX.narrow : RIM_PX.wide });
    const ratio = () => Math.min(PIXEL_RATIO_MAX, window.devicePixelRatio || 1);
    let view = startView(picture, screen());
    let glide: { from: MapView; to: MapView; start: number } | null = null;
    let frame = 0;
    let scale = 0;
    let watched: HTMLElement | null = null;

    const draw = (now: number) => {
      frame = 0;
      if (glide) {
        const part = (now - glide.start) / GLIDE_MS;
        view = between(glide.from, glide.to, Math.max(0, part));
        if (part >= 1) glide = null;
        else request();
      }
      drawMap(surface, picture, view, ratio(), tiles.get, sheet);
      // While gliding, only what is needed at its end
      tiles.want(neededTiles(picture, glide?.to ?? view, ratio()));
      names.style.transform = `translate(${-view.x * view.scale}px, ${-view.y * view.scale}px)`;
      const zoomed = view.scale !== scale;
      if (zoomed) {
        scale = view.scale;
        names.style.setProperty('--scale', String(scale));
        setPercent(Math.round(scale * 100));
      }
      moving.current(view, zoomed);
      const panel = names.querySelector<HTMLElement>('[data-half] > *');
      if (panel !== watched) {
        if (watched) size.unobserve(watched);
        // It grows when its picture and numbers arrive
        if (panel) size.observe(panel);
        watched = panel;
      }
      if (panel?.parentElement) {
        const { x, y, half } = panel.parentElement.dataset;
        const gap = Number(half ?? 0) + WINDOW_GAP;
        const { left, shift } = besidePoint(view, toScreen(view, { x: Number(x), y: Number(y) }), { width: panel.offsetWidth, height: panel.offsetHeight }, gap, WINDOW_RIM);
        panel.style.left = `${left ? -gap - panel.offsetWidth : gap}px`;
        panel.style.top = `${shift}px`;
      }
    };
    const request = () => {
      if (frame === 0) frame = requestAnimationFrame(draw);
    };
    const tiles: TilePictures = openTilePictures(picture, { onChange: request, onLoading: setLoading, onProblem: () => setProblem(true), kept: window.matchMedia('(pointer: coarse)').matches ? TILES_KEPT.coarse : TILES_KEPT.fine });
    // Without these pictures the map stands on the page alone
    let sheet: SheetPictures | null = null;
    const [parchment, edge] = ['parchment', 'edge'].map((name) => Object.assign(new Image(), { src: `/maps/${name}.webp` }));
    void Promise.all([parchment.decode(), edge.decode()]).then(
      () => {
        if (stop.signal.aborted) return;
        sheet = { parchment, edge };
        request();
      },
      () => console.error('[maps] Loading the parchment failed'),
    );
    const change = (next: (view: MapView) => MapView, smooth: boolean) => {
      const to = next(glide?.to ?? view);
      if (smooth && !reducedMotion()) glide = { from: view, to, start: performance.now() };
      else {
        glide = null;
        view = to;
      }
      request();
    };
    move.current = change;

    const at = (event: { clientX: number; clientY: number }): Point => {
      const rect = box.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    find.current = (pointer) => {
      const point = toMap(view, pointer ? at(pointer) : { x: view.width / 2, y: view.height / 2 });
      return point.x >= 0 && point.y >= 0 && point.x <= picture.width && point.y <= picture.height ? point : null;
    };
    const fingers = new Map<number, Point>();
    let dragged = false;
    let from: Point | null = null;
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || (event.target instanceof Element && event.target.closest('[data-map-panel]'))) return;
      if (glide) change(() => view, false);
      fingers.set(event.pointerId, at(event));
      if (fingers.size === 1) {
        dragged = false;
        from = at(event);
      }
    };
    const moved = (event: PointerEvent) => {
      const before = fingers.get(event.pointerId);
      if (!before) return;
      const now = at(event);
      if (!dragged && fingers.size === 1 && from && Math.hypot(now.x - from.x, now.y - from.y) < CLICK_PX) return;
      if (!dragged) {
        dragged = true;
        box.dataset.dragging = 'true';
      }
      // From now on the pointer belongs to the map, also outside of it
      if (!box.hasPointerCapture(event.pointerId)) box.setPointerCapture(event.pointerId);
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
      fingers.set(event.pointerId, now);
      change((view) => (other ? pinch(picture, view, [before, other], [now, other]) : panBy(picture, view, now.x - before.x, now.y - before.y)), false);
    };
    const up = (event: PointerEvent) => {
      fingers.delete(event.pointerId);
      if (fingers.size === 0) delete box.dataset.dragging;
    };
    // The click after a drag belongs to the drag, not to the place under it
    const click = (event: MouseEvent) => {
      if (!dragged || event.detail === 0) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    };
    const wheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-map-panel]')) return;
      event.preventDefault();
      const px = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_PX : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? WHEEL_PAGE_PX : 1);
      // Two fingers on a touchpad arrive as a wheel with Ctrl and in small steps
      const factor = Math.exp(-Math.max(-300, Math.min(300, px)) * (event.ctrlKey ? 0.01 : 0.0016));
      change((view) => zoomAt(picture, view, at(event), factor), false);
    };
    const middle = (view: MapView): Point => ({ x: view.width / 2, y: view.height / 2 });
    const key = (event: KeyboardEvent) => {
      if (event.target !== box || event.ctrlKey || event.metaKey || event.altKey) return;
      const pan = (dx: number, dy: number) => () => change((view) => panBy(picture, view, dx, dy), true);
      const zoom = (factor: number) => () => change((view) => zoomAt(picture, view, middle(view), factor), true);
      const keys: Partial<Record<string, () => void>> = {
        ArrowLeft: pan(KEY_PAN_PX, 0),
        ArrowRight: pan(-KEY_PAN_PX, 0),
        ArrowUp: pan(0, KEY_PAN_PX),
        ArrowDown: pan(0, -KEY_PAN_PX),
        '+': zoom(ZOOM_STEP),
        '=': zoom(ZOOM_STEP),
        '-': zoom(1 / ZOOM_STEP),
        '0': () => change((view) => fitView(picture, view), true),
      };
      const run = keys[event.key];
      if (!run) return;
      event.preventDefault();
      run();
    };
    // Focusing a name outside the screen must not scroll the box away under the canvas
    const hold = () => box.scrollTo(0, 0);
    const size = new ResizeObserver(() => change((view) => resized(picture, view, screen()), false));

    const stop = new AbortController();
    const { signal } = stop;
    box.addEventListener('pointerdown', down, { signal });
    box.addEventListener('pointermove', moved, { signal });
    box.addEventListener('pointerup', up, { signal });
    box.addEventListener('pointercancel', up, { signal });
    box.addEventListener('click', click, { signal, capture: true });
    box.addEventListener('wheel', wheel, { signal, passive: false });
    box.addEventListener('keydown', key, { signal });
    box.addEventListener('scroll', hold, { signal });
    size.observe(box);
    request();
    return () => {
      stop.abort();
      size.disconnect();
      cancelAnimationFrame(frame);
      tiles.close();
      move.current = null;
      find.current = () => null;
    };
  }, [picture, root, canvas, layer]);

  const zoom = useCallback((factor: number) => move.current?.((view) => zoomAt(picture, view, { x: view.width / 2, y: view.height / 2 }, factor), true), [picture]);
  const controls: MapControls = {
    zoomIn: () => zoom(ZOOM_STEP),
    zoomOut: () => zoom(1 / ZOOM_STEP),
    fit: () => move.current?.((view) => fitView(picture, view), true),
    show: (point, room) => move.current?.((view) => reveal(picture, view, point, { ...ROOM, ...room }), true),
    cover: (below) => move.current?.((view) => covered(picture, view, below), true),
    pointAt: (at) => find.current(at),
  };
  return { controls, percent, loading, problem };
}
