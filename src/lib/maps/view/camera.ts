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

type Screen = Pick<MapView, 'width' | 'height'>;

/** The scale that shows the whole map */
export const fitScale = (size: MapSize, screen: Screen): number => Math.min(SCALE_MAX, Math.max(1e-6, Math.min(screen.width / size.width, screen.height / size.height)));

/** Start of the shown part along one side: a map smaller than the screen stands in the middle, a larger one never leaves a gap */
const held = (start: number, shown: number, length: number): number => (shown >= length ? (length - shown) / 2 : Math.min(Math.max(start, 0), length - shown));

/** The view inside what the map allows */
export function holdView(size: MapSize, view: MapView): MapView {
  const least = fitScale(size, view);
  const scale = Math.min(SCALE_MAX, Math.max(least, view.scale));
  return { ...view, scale, x: held(view.x, view.width / scale, size.width), y: held(view.y, view.height / scale, size.height) };
}

export const fitView = (size: MapSize, { width, height }: Screen): MapView => holdView(size, { x: 0, y: 0, scale: 0, width, height });

export const panBy = (size: MapSize, view: MapView, dx: number, dy: number): MapView => holdView(size, { ...view, x: view.x - dx / view.scale, y: view.y - dy / view.scale });

export const toScreen = (view: MapView, point: Point): Point => ({ x: (point.x - view.x) * view.scale, y: (point.y - view.y) * view.scale });
export const toMap = (view: MapView, point: Point): Point => ({ x: view.x + point.x / view.scale, y: view.y + point.y / view.scale });

/** Zooms so that what is under `at` stays there */
export function zoomAt(size: MapSize, view: MapView, at: Point, factor: number): MapView {
  const under = toMap(view, at);
  const scale = Math.min(SCALE_MAX, Math.max(fitScale(size, view), view.scale * factor));
  return holdView(size, { ...view, scale, x: under.x - at.x / scale, y: under.y - at.y / scale });
}

/** Two fingers moving from one pair of points to another */
export function pinch(size: MapSize, view: MapView, from: readonly [Point, Point], to: readonly [Point, Point]): MapView {
  const middle = ([a, b]: readonly [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const apart = ([a, b]: readonly [Point, Point]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const [start, end] = [middle(from), middle(to)];
  return panBy(size, zoomAt(size, view, start, apart(to) / apart(from)), end.x - start.x, end.y - start.y);
}

/** Another screen size: the middle stays, and a map shown whole stays whole */
export function resized(size: MapSize, view: MapView, screen: Screen): MapView {
  if (view.scale <= fitScale(size, view) * 1.001) return fitView(size, screen);
  const middle = toMap(view, { x: view.width / 2, y: view.height / 2 });
  return holdView(size, { scale: view.scale, ...screen, x: middle.x - screen.width / view.scale / 2, y: middle.y - screen.height / view.scale / 2 });
}

/** Moves as little as needed so that a point stands at least `margin` away from the rims */
export function reveal(size: MapSize, view: MapView, point: Point, margin: { left: number; top: number; right: number; bottom: number }): MapView {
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
