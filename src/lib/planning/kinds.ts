/**
 * Kinds of campaign content planning enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parsePlanEntry, parsePlanFolder } from './entry';

export const PLANNING_CONTENT = {
  plan_folder: strict(parsePlanFolder),
  plan_entry: strict(parsePlanEntry),
} as const satisfies ContentKinds;
