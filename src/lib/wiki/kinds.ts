/**
 * Kinds of campaign content the codex enters (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseWikiComment } from './comments';
import { parseWikiPayload } from './entry';
import { parseWikiFragment } from './secrets';

export const WIKI_CONTENT = {
  wiki: strict(parseWikiPayload),
  wiki_fragment: strict(parseWikiFragment),
  wiki_comment: strict(parseWikiComment),
} as const satisfies ContentKinds;
