/**
 * Things to place on drawn maps (plan 20261224_plan_map_drawing.md, section
 * 7). The pictures and their origin: scripts/maps/objects.json, same order.
 * As with the materials a changed one is added and the old one stays.
 */
import { LETTERS } from './letters';
import { CLOUDS, MATERIAL_EDGES, materialOf, materialPicture } from './materials';

interface MapObject {
  id: string;
  use: 'inside' | 'outside';
  /** Its real size in metres, as printed by scripts/maps/objects.mjs */
  width: number;
  height: number;
  high: number;
  /** Also stored large, for what covers many cells */
  fine?: true;
  /** Grown, not made: no two of them lie the same way */
  natural?: true;
}

export const OBJECTS = [
  { id: 'bench-table@1', use: 'inside', width: 2.24, height: 3.03, high: 0.75 },
  { id: 'round-table@1', use: 'inside', width: 1.4, height: 1.4, high: 1.01 },
  { id: 'table@1', use: 'inside', width: 1.8, height: 0.66, high: 0.55 },
  { id: 'stool@1', use: 'inside', width: 0.43, height: 0.44, high: 0.44 },
  { id: 'chair@1', use: 'inside', width: 0.69, height: 0.66, high: 2.27 },
  { id: 'bench@1', use: 'inside', width: 1.17, height: 0.5, high: 0.89 },
  { id: 'bed@1', use: 'inside', width: 1.5, height: 2.05, high: 1.53 },
  { id: 'shelf@1', use: 'inside', width: 1.38, height: 0.59, high: 2.06 },
  { id: 'chest@1', use: 'inside', width: 0.89, height: 0.52, high: 0.5 },
  { id: 'barrel@1', use: 'inside', width: 0.58, height: 0.58, high: 0.9 },
  { id: 'crate@1', use: 'inside', width: 0.71, height: 0.4, high: 0.4 },
  { id: 'open-crate@1', use: 'inside', width: 0.53, height: 1.16, high: 0.45 },
  { id: 'bucket@1', use: 'inside', width: 0.35, height: 0.34, high: 0.35 },
  { id: 'spinning-wheel@1', use: 'inside', width: 0.49, height: 1.03, high: 0.97 },
  { id: 'oak@1', use: 'outside', width: 5.18, height: 5.2, high: 3, fine: true, natural: true },
  { id: 'beech@1', use: 'outside', width: 5.26, height: 5.37, high: 3, fine: true, natural: true },
  { id: 'autumn-tree@1', use: 'outside', width: 5.33, height: 4.98, high: 3, fine: true, natural: true },
  { id: 'bush@1', use: 'outside', width: 1.79, height: 1.96, high: 2.34, natural: true },
  { id: 'small-bush@1', use: 'outside', width: 1.04, height: 0.71, high: 1.02, natural: true },
  { id: 'fern@1', use: 'outside', width: 0.99, height: 0.9, high: 0.43, natural: true },
  { id: 'stump@1', use: 'outside', width: 1.42, height: 1.59, high: 0.57, natural: true },
  { id: 'log@1', use: 'outside', width: 3.05, height: 0.28, high: 0.29, natural: true },
  { id: 'round-rock@1', use: 'outside', width: 1.58, height: 1.44, high: 0.74, natural: true },
  { id: 'flat-rock@1', use: 'outside', width: 1.69, height: 1.22, high: 0.74, natural: true },
  { id: 'boulder@1', use: 'outside', width: 2.12, height: 1.97, high: 1.77, natural: true },
  { id: 'fire-pit@1', use: 'outside', width: 1.45, height: 1.44, high: 0.39 },
  { id: 'ship@1', use: 'outside', width: 21.98, height: 5.23, high: 7.97, fine: true },
  { id: 'red-rug@1', use: 'inside', width: 3.75, height: 3.5, high: 0.01, fine: true },
  { id: 'green-rug@1', use: 'inside', width: 2.4, height: 1.7, high: 0.01, fine: true },
  { id: 'stairs@1', use: 'inside', width: 1.5, height: 3, high: 0.3, fine: true },
  { id: 'hearth@1', use: 'inside', width: 1, height: 2, high: 1, fine: true },
  { id: 'jetty@1', use: 'outside', width: 3, height: 6, high: 0.6, fine: true },
] as const satisfies readonly MapObject[];

export type ObjectId = (typeof OBJECTS)[number]['id'];

const known = new Map<string, MapObject>(OBJECTS.map((object) => [object.id, object]));
/** Null for one a newer version of the app added */
export const objectOf = (id: string): MapObject | null => known.get(id) ?? null;
export const isObjectId = (id: string): id is ObjectId => known.has(id);

/** On maps of whole regions a table would be a dot nobody finds again */
const LEAST = 0.4;
/** Its real size in cells, for cells that are `metres` long */
export function naturalSize({ width, height }: Pick<MapObject, 'width' | 'height'>, metres: number): { width: number; height: number } {
  const scale = Math.max(1 / metres, LEAST / Math.max(width, height));
  return { width: width * scale, height: height * scale };
}
/** Lies on the ground, so furniture stands on it */
export const isFlat = (id: string): boolean => (known.get(id)?.high ?? 1) < 0.05;

const EDGES = [128, 512] as const;
const FINE_EDGES = [128, 512, 1024] as const;
export const objectPicture = (id: string, edge: number): string => `/maps/objects/${id.replace('@', '-')}-${edge}.webp`;

/** Where the pictures of a material, an object, the clouds or the letters lie, by their edge; null for what this version doesn't know */
export function picturesOf(name: string): { edges: readonly number[]; address: (edge: number) => string } | null {
  if (name === LETTERS.name) return { edges: [LETTERS.edge], address: () => LETTERS.address };
  if (name === CLOUDS.name) return { edges: [CLOUDS.edge], address: () => CLOUDS.address };
  const object = known.get(name);
  if (object) return { edges: object.fine ? FINE_EDGES : EDGES, address: (edge) => objectPicture(name, edge) };
  return materialOf(name) ? { edges: MATERIAL_EDGES, address: (edge) => materialPicture(name, edge) } : null;
}
/** The smallest edge that is sharp enough for `pixels` on the screen, or the largest there is */
export const edgeFor = (edges: readonly number[], pixels: number): number => edges.find((edge) => edge * 1.25 >= pixels) ?? edges[edges.length - 1];
