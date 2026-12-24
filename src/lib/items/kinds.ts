/**
 * The kinds of campaign content items enter (campaignContent/registry.ts):
 * item conditions, and what DM roles noted about text items.
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseConditionSettings } from './conditions';
import { parseTextItemNotes } from './textNotes';

export const CONDITION_CONTENT = {
  item_conditions: strict(parseConditionSettings),
} as const satisfies ContentKinds;

export const TEXT_NOTES_CONTENT = {
  text_item_notes: strict(parseTextItemNotes),
} as const satisfies ContentKinds;
