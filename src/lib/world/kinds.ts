/**
 * Kinds of campaign content the world register enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseWorldNode } from './node';
import { parseWorldSecret } from './secret';
import { parseWhereabouts } from './whereabouts';

export const WORLD_CONTENT = {
  world: strict(parseWorldNode),
  world_secret: strict(parseWorldSecret),
  whereabouts: strict(parseWhereabouts),
} as const satisfies ContentKinds;
