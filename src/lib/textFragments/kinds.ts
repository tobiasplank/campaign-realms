/**
 * The kind of campaign content secret passages of texts enter
 * (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseTextFragment } from './fragment';

export const TEXT_FRAGMENT_CONTENT = {
  text_fragment: strict(parseTextFragment),
} as const satisfies ContentKinds;
