/**
 * What drawn maps are painted with (plan 20261224_plan_map_drawing.md,
 * section 7). The pictures and their origin: scripts/maps/materials.json,
 * same order. A drawing names a material with its version, so a changed one
 * is added and the old one stays.
 */
interface Material {
  id: string;
  use: 'ground' | 'floor' | 'wall' | 'water';
  /** How many cells its picture covers before it repeats */
  cells: number;
  /** Water: its color where it is deep, and the ground its shore is made of */
  deep?: string;
  shore?: string;
}

export const MATERIALS = [
  { id: 'meadow@1', use: 'ground', cells: 2.7 },
  { id: 'dry-grass@1', use: 'ground', cells: 4.7 },
  { id: 'forest-floor@1', use: 'ground', cells: 3.6 },
  { id: 'earth@1', use: 'ground', cells: 3.4 },
  { id: 'cobbles@1', use: 'ground', cells: 2.4 },
  { id: 'sand@1', use: 'ground', cells: 3 },
  { id: 'rock@1', use: 'ground', cells: 3.5 },
  { id: 'field@1', use: 'ground', cells: 2.4 },
  { id: 'snow@1', use: 'ground', cells: 4 },
  { id: 'planks@1', use: 'floor', cells: 1.9 },
  { id: 'flagstones@1', use: 'floor', cells: 2.1 },
  { id: 'paving@1', use: 'floor', cells: 1.8 },
  { id: 'stone@1', use: 'wall', cells: 1.25 },
  { id: 'timber@1', use: 'wall', cells: 0.9 },
  { id: 'cave@1', use: 'wall', cells: 2 },
  { id: 'water@1', use: 'water', cells: 9, deep: 'rgb(18 58 82)', shore: 'sand@1' },
  { id: 'marsh@1', use: 'water', cells: 9, deep: 'rgb(34 42 28)', shore: 'earth@1' },
] as const satisfies readonly Material[];

export type MaterialId = (typeof MATERIALS)[number]['id'];

const known = new Map<string, Material>(MATERIALS.map((material) => [material.id, material]));
/** Null for one a newer version of the app added */
export const materialOf = (id: string): Material | null => known.get(id) ?? null;
/** Null for everything that is no water */
export function waterOf(id: string): { deep: string; shore: string } | null {
  const { deep, shore } = known.get(id) ?? {};
  return deep && shore ? { deep, shore } : null;
}
export const materialsFor = (use: Material['use']): MaterialId[] => MATERIALS.filter((material) => material.use === use).map(({ id }) => id);

/** Edges the pictures are stored in (scripts/maps/materials.mjs) */
export const MATERIAL_EDGES = [256, 512, 1024] as const;
export const materialPicture = (id: string, edge: (typeof MATERIAL_EDGES)[number]): string => `/maps/materials/${id.replace('@', '-')}-${edge}.webp`;
/** The picture sharp enough for a repetition that is `pixels` wide on the screen */
export const edgeFor = (pixels: number): (typeof MATERIAL_EDGES)[number] => MATERIAL_EDGES.find((edge) => edge * 1.25 >= pixels) ?? 1024;
