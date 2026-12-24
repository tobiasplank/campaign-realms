/**
 * Kind of campaign content maps enters (campaignContent/registry.ts, plan 09).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseMap, parseMapSecret } from './map';

export const MAP_CONTENT = {
  map: strict(parseMap),
  map_secret: strict(parseMapSecret),
} as const satisfies ContentKinds;
