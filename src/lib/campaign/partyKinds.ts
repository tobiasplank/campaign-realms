/**
 * The kind of campaign content adventuring parties enter (campaignContent/registry.ts).
 */
import type { ContentKinds } from '../campaignContent/registry';
import { parseParty } from './party';

export const PARTY_CONTENT = {
  party: parseParty,
} as const satisfies ContentKinds;
