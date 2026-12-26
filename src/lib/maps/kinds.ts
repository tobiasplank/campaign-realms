/**
 * Kind of campaign content maps enters (campaignContent/registry.ts, plan 09).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseDrawingHead } from './drawing/head';
import { parseMap, parseMapSecret } from './map';

export const MAP_CONTENT = {
  map: strict(parseMap),
  map_secret: strict(parseMapSecret),
} as const satisfies ContentKinds;

/** Apart from the maps: only DM roles' pages that draw ever ask for it (plan map drawing) */
export const DRAWING_CONTENT = {
  map_drawing: strict(parseDrawingHead),
} as const satisfies ContentKinds;
