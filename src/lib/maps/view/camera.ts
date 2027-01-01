/**
 * The camera over a map (plan 09, building plan 3): which part the screen
 * shows while someone drags, zooms or steps with the keys. Pure; lengths on
 * the screen are CSS pixels.
 */
import type { Point } from '../grid';
import type { MapSize, MapView } from '../tiles';

/** Screen pixels per map pixel at most, so single pixels never fill the screen */
export const SCALE_MAX = 4;
/** One step of the zoom buttons and keys */
export const ZOOM_STEP = 1.4;

/** What a camera moves over: a map, or something laid out in pixels of the page (the world's family tree) with limits of its own */
export interface CameraSize extends MapSize {
  scaleMax?: number;
  /** Shown whole, it is never larger than this */
  fitMax?: number;
  /** The start shows this point at the top in the middle, at a scale one can read */
  opensAt?: Point;
}

/** Smallest scale at the start when `opensAt` is given */
const START_SCALE = 0.9;

const most = (size: CameraSize): number => size.scaleMax ?? SCALE_MAX;

type Screen = Pick<MapView, 'width' | 'height' | 'rim'>;

interface Margin {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The scale that shows the whole map with its rim of parchment */
export function fitScale(size: CameraSize, { width, height, rim = 0 }: Screen): number {
  return Math.min(size.fitMax ?? most(size), Math.max(1e-6, Math.min((width - 2 * rim) / size.width, (height - 2 * rim) / size.height)));
}

/** Start of the shown part along one side: a map smaller than the screen stands in the middle, a larger one leaves at most its rim free */
const held = (start: number, shown: number, length: number, rim: number): number => (shown >= length + 2 * rim ? (length - shown) / 2 : Math.min(Math.max(start, 0 - rim), length + rim - shown));

/** The view inside what the map allows */
export function holdView(size: CameraSize, view: MapView): MapView {
  const least = fitScale(size, view);
  const scale = Math.min(most(size), Math.max(least, view.scale));
  const rim = (view.rim ?? 0) / scale;
  return { ...view, scale, x: held(view.x, view.width / scale, size.width, rim), y: held(view.y, (view.height - (view.below ?? 0)) / scale, size.height, rim) };
}

/** The same view while a window covers `below` pixels at the bottom: the map may slide up behind it, and settles back at 0 */
export const covered = (size: CameraSize, view: MapView, below: number): MapView => holdView(size, { ...view, below });

export const fitView = (size: CameraSize, { width, height, rim }: Screen): MapView => holdView(size, { x: 0, y: 0, scale: 0, width, height, rim });

/** A map much wider or higher than the screen would show only a sliver of itself */
const FILL_MAX = 4;

/** The scale at which the map leaves no empty rim */
const fillScale = (size: CameraSize, screen: Screen): number => Math.min(most(size), FILL_MAX * fitScale(size, screen), Math.max(screen.width / size.width, screen.height / size.height));

/** What a map shows first: its middle, filling the screen. The whole map is one step away (`fitView`). */
export function startView(size: CameraSize, screen: Screen): MapView {
  const { width, height, rim } = screen;
  if (size.opensAt) {
    // As large as its width allows: what is below comes by dragging
    const scale = Math.max(fitScale(size, screen), START_SCALE, Math.min(size.fitMax ?? 1, width / size.width));
    return holdView(size, { x: size.opensAt.x - width / scale / 2, y: size.opensAt.y - (rim ?? 0) / scale, scale, width, height, rim });
  }
  const scale = fillScale(size, screen);
  return holdView(size, { x: (size.width - width / scale) / 2, y: (size.height - height / scale) / 2, scale, width, height, rim });
}

/** An area in the middle of the screen, as large as all of it fits */
export function framed(size: CameraSize, view: MapView, area: MapSize & Point): MapView {
  // All of it with its rim is the start of every map
  if (area.width >= size.width && area.height >= size.height) return holdView(size, { ...fitView(size, view), below: view.below });
  const scale = Math.min(most(size), Math.max(fitScale(size, view), Math.min(view.width / area.width, view.height / area.height)));
  return holdView(size, { ...view, scale, x: area.x + area.width / 2 - view.width / scale / 2, y: area.y + area.height / 2 - view.height / scale / 2 });
}

export const panBy = (size: CameraSize, view: MapView, dx: number, dy: number): MapView => holdView(size, { ...view, x: view.x - dx / view.scale, y: view.y - dy / view.scale });

/** Laid out anew, what stood at `from` stands at `to`: it stays where it is on the screen */
export const follow = (size: CameraSize, view: MapView, from: Point, to: Point): MapView => holdView(size, { ...view, x: view.x + to.x - from.x, y: view.y + to.y - from.y });

export const toScreen = (view: MapView, point: Point): Point => ({ x: (point.x - view.x) * view.scale, y: (point.y - view.y) * view.scale });
export const toMap = (view: MapView, point: Point): Point => ({ x: view.x + point.x / view.scale, y: view.y + point.y / view.scale });

/** Zooms so that what is under `at` stays there */
export function zoomAt(size: CameraSize, view: MapView, at: Point, factor: number): MapView {
  const under = toMap(view, at);
  const scale = Math.min(most(size), Math.max(fitScale(size, view), view.scale * factor));
  return holdView(size, { ...view, scale, x: under.x - at.x / scale, y: under.y - at.y / scale });
}

/** Two fingers moving from one pair of points to another */
export function pinch(size: CameraSize, view: MapView, from: readonly [Point, Point], to: readonly [Point, Point]): MapView {
  const middle = ([a, b]: readonly [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const apart = ([a, b]: readonly [Point, Point]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const [start, end] = [middle(from), middle(to)];
  return panBy(size, zoomAt(size, view, start, apart(to) / apart(from)), end.x - start.x, end.y - start.y);
}

/** Another screen size: the middle stays, a map shown whole stays whole, and one that just filled the screen still does */
export function resized(size: CameraSize, view: MapView, screen: Screen): MapView {
  if (view.scale <= fitScale(size, view) * 1.001) return fitView(size, screen);
  const middle = toMap(view, { x: view.width / 2, y: view.height / 2 });
  const scale = Math.abs(view.scale / fillScale(size, view) - 1) < 0.001 ? fillScale(size, screen) : view.scale;
  return holdView(size, { ...view, ...screen, scale, x: middle.x - screen.width / scale / 2, y: middle.y - screen.height / scale / 2 });
}

/** Moves as little as needed so that a point stands at least `margin` away from the rims, after coming nearer when the view is smaller than `least` */
export function reveal(size: CameraSize, from: MapView, point: Point, margin: Margin, least = 0): MapView {
  const view = from.scale < least ? zoomAt(size, from, toScreen(from, point), least / from.scale) : from;
  const at = toScreen(view, point);
  const shift = (value: number, low: number, high: number) => (high < low ? (low + high) / 2 - value : Math.min(Math.max(value, low), high) - value);
  return panBy(size, view, shift(at.x, margin.left, view.width - margin.right), shift(at.y, margin.top, view.height - margin.bottom));
}

/** A step of a glide from one view to another, `part` from 0 to 1; zooming feels even because the scale grows by factors */
export function between(from: MapView, to: MapView, part: number): MapView {
  if (part >= 1) return to;
  const eased = 1 - (1 - part) ** 3;
  const scale = from.scale * (to.scale / from.scale) ** eased;
  const middle = (view: MapView) => toMap(view, { x: view.width / 2, y: view.height / 2 });
  const [start, end] = [middle(from), middle(to)];
  // Along the way of the scale, so that the point under the pointer stays put
  const way = Math.abs(to.scale - from.scale) < 1e-9 ? eased : (1 / from.scale - 1 / scale) / (1 / from.scale - 1 / to.scale);
  return { ...to, scale, x: start.x + (end.x - start.x) * way - to.width / scale / 2, y: start.y + (end.y - start.y) * way - to.height / scale / 2 };
}
