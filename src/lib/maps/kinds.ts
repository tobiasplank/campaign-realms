/**
 * Kind of campaign content maps enters (campaignContent/registry.ts, plan 09).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseDrawingHead } from './drawing/head';
import { parseViewHead } from './fog/view';
import { parseBoardHead } from './figures/head';
import { parseMap, parseMapSecret } from './map';
import { parseTravelMeans } from './travel/means';

export const MAP_CONTENT = {
  map: strict(parseMap),
  map_secret: strict(parseMapSecret),
} as const satisfies ContentKinds;

/** Apart from the maps: only DM roles' pages that draw ever ask for it (plan map drawing) */
export const DRAWING_CONTENT = {
  map_drawing: strict(parseDrawingHead),
} as const satisfies ContentKinds;

/** All figures of a map, for DM roles' pages only (plan map figures) */
export const BOARD_CONTENT = {
  map_board: strict(parseBoardHead),
} as const satisfies ContentKinds;

/** What a group sees of a map with fog; players read it without knowing of the map (plan map fog) */
export const VIEW_CONTENT = {
  map_view: strict(parseViewHead),
} as const satisfies ContentKinds;

/** Means of travel the campaign made up, for all its maps (plan 10, step 1b) */
export const MEANS_CONTENT = {
  travel_means: strict(parseTravelMeans),
} as const satisfies ContentKinds;
