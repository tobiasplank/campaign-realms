/**
 * Kinds of campaign content the world register enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseWorldSecretRow } from './links';
import { parseWorldNode } from './node';
import { parseWorldTies } from './ties';
import { parseWhereabouts } from './whereabouts';

export const WORLD_CONTENT = {
  world: strict(parseWorldNode),
  world_secret: strict(parseWorldSecretRow),
  world_ties: strict(parseWorldTies),
  whereabouts: strict(parseWhereabouts),
} as const satisfies ContentKinds;
