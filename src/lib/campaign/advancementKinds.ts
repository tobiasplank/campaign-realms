/**
 * The kind of campaign content the ledger of Experience Points enters
 * (campaignContent/registry.ts).
 */
import type { ContentKinds } from '../campaignContent/registry';
import { parseAdvancementLedger } from './advancements';

export const ADVANCEMENT_CONTENT = {
  advancements: parseAdvancementLedger,
} as const satisfies ContentKinds;
