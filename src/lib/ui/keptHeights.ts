/**
 * Heights of page areas as they were on the last visit (plan
 * 20261223_audit_2a_fixplan.md, S3): an area whose content needs the
 * member's keys keeps its place until the content is there, so nothing
 * below it moves. This device stores numbers only (area, window width,
 * height), never content. `KeptArea` (components/base/Placeholder.tsx) uses
 * it; pages apply it before the first paint
 * with `KeptHeights.astro`.
 */
import { isObject } from '../validate';

export const KEPT_HEIGHTS_KEY = 'realm:kept-heights';
/** Areas remembered at most, oldest first out */
export const KEPT_HEIGHTS_MAX = 60;
/** A window this much wider or narrower wraps the text differently, so its heights don't count */
export const KEPT_WIDTH_TOLERANCE = 32;
const HEIGHT_MAX = 20_000;

/** Area to [window width, height] */
export type KeptHeights = Record<string, [number, number]>;

const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= HEIGHT_MAX;

/** Parses the stored map; entries of another shape are left out */
export function parseKeptHeights(stored: string | null): KeptHeights {
  if (!stored) return {};
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return {};
  }
  if (!isObject(value)) return {};
  const heights: KeptHeights = {};
  for (const [area, entry] of Object.entries(value)) {
    if (Array.isArray(entry) && entry.length === 2 && isSize(entry[0]) && isSize(entry[1])) heights[area] = [entry[0], entry[1]];
  }
  return heights;
}

/** The area's height in a window of this width; null when unknown (0: it showed nothing) */
export function keptHeight(heights: KeptHeights, area: string, width: number): number | null {
  const entry = Object.hasOwn(heights, area) ? heights[area] : undefined;
  return entry && Math.abs(entry[0] - width) <= KEPT_WIDTH_TOLERANCE ? entry[1] : null;
}

/** The map with the area's new height as its newest entry */
export function withKeptHeight(heights: KeptHeights, area: string, width: number, height: number): KeptHeights {
  const others = Object.entries(heights).filter(([key]) => key !== area);
  return Object.fromEntries([...others.slice(-(KEPT_HEIGHTS_MAX - 1)), [area, [Math.round(width), Math.round(height)]]]);
}

/** Reads one area's height on this device; null on the server and when unknown */
export function readKeptHeight(area: string): number | null {
  if (typeof window === 'undefined') return null;
  try {
    return keptHeight(parseKeptHeights(window.localStorage.getItem(KEPT_HEIGHTS_KEY)), area, window.innerWidth);
  } catch {
    return null; // storage is blocked: the estimate counts
  }
}

export function storeKeptHeight(area: string, height: number): void {
  try {
    const stored = parseKeptHeights(window.localStorage.getItem(KEPT_HEIGHTS_KEY));
    if (keptHeight(stored, area, window.innerWidth) === Math.round(height)) return;
    window.localStorage.setItem(KEPT_HEIGHTS_KEY, JSON.stringify(withKeptHeight(stored, area, window.innerWidth, height)));
  } catch {
    // Storage is blocked: the next visit starts with the estimate
  }
}
