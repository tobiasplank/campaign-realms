/**
 * The kind of campaign content for papers read in a shop before buying them
 * (campaignContent/registry.ts). Apart from kinds.ts, so only pages that open
 * such a paper load its parser.
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseShelfCopy } from './shelfCopy';

export const SHELF_COPY_CONTENT = { shop_paper: strict(parseShelfCopy) } as const satisfies ContentKinds;
