/**
 * The roadmap on the start page (redesign, stage 1): what is there, what is
 * being built and what is planned. Titles and texts stand in the dictionaries
 * (`home.road.<id>`); a step moves on by moving its line here.
 */

/** Pictures of the steps to come, files in src/components/home/pictures/ */
export type RoadItemPicture = 'cartographers-tools' | 'backpack' | 'horn' | 'tent' | 'hooded-lantern' | 'map' | 'dice';

/** Released, oldest first, with the day it came online */
export const ROAD_DONE = [
  { id: 'first', date: '2026-12-14' },
  { id: 'fightPage', date: '2026-12-17' },
  { id: 'paintings', date: '2026-12-24' },
  { id: 'mapFights', date: '2026-12-28' },
  { id: 'npcs', date: '2026-12-30' },
  { id: 'look', date: '2026-12-31' },
  { id: 'together', date: '2026-12-31' },
  { id: 'places', date: '2026-12-31' },
] as const;

type RoadItem = { id: string; picture: RoadItemPicture };

export const ROAD_NOW = [
  { id: 'drawTogether', picture: 'cartographers-tools' },
] as const satisfies readonly RoadItem[];

/** In the order they are to be built */
export const ROAD_PLANNED = [
  { id: 'questItems', picture: 'backpack' },
  { id: 'reinforcements', picture: 'horn' },
  { id: 'travel', picture: 'tent' },
  { id: 'light', picture: 'hooded-lantern' },
  { id: 'generated', picture: 'map' },
  { id: 'oneShots', picture: 'dice' },
] as const satisfies readonly RoadItem[];

export type RoadStep = (typeof ROAD_DONE)[number]['id'] | (typeof ROAD_NOW)[number]['id'] | (typeof ROAD_PLANNED)[number]['id'];
