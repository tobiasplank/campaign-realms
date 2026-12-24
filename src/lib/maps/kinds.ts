/**
 * Kind of campaign content maps enters (campaignContent/registry.ts, plan 09).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseMap } from './map';

export const MAP_CONTENT = {
  map: strict(parseMap),
} as const satisfies ContentKinds;
