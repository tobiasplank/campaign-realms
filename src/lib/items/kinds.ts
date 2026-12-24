/**
 * The kind of campaign content item conditions enter (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseConditionSettings } from './conditions';

export const CONDITION_CONTENT = {
  item_conditions: strict(parseConditionSettings),
} as const satisfies ContentKinds;
