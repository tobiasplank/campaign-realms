/**
 * The roadmap on the start page (redesign, stage 1): what is there, what is
 * being built and what is planned. Titles and texts stand in the dictionaries
 * (`home.road.<id>`); a step moves on by moving its line here.
 */

/** Pictures of the steps being built, files in src/components/home/pictures/ */
export type RoadItemPicture = 'longsword' | 'hooded-lantern' | 'book' | 'tent' | 'backpack' | 'cartographers-tools';

/** Released, oldest first, with the day it came online */
export const ROAD_DONE = [
  { id: 'first', date: '2026-12-14' },
  { id: 'fightPage', date: '2026-12-17' },
  { id: 'paintings', date: '2026-12-21' },
  { id: 'maps', date: '2026-12-24' },
  { id: 'mapFights', date: '2026-12-28' },
  { id: 'npcs', date: '2026-12-30' },
] as const;

export const ROAD_NOW = [
  { id: 'look', picture: 'hooded-lantern' },
  { id: 'battlefield', picture: 'longsword' },
  { id: 'albums', picture: 'book' },
  { id: 'rest', picture: 'tent' },
  { id: 'handover', picture: 'backpack' },
  { id: 'drawTogether', picture: 'cartographers-tools' },
] as const satisfies readonly { id: string; picture: RoadItemPicture }[];

export const ROAD_PLANNED = [{ id: 'colors' }, { id: 'oneShots' }] as const;

export type RoadStep = (typeof ROAD_DONE)[number]['id'] | (typeof ROAD_NOW)[number]['id'] | (typeof ROAD_PLANNED)[number]['id'];
