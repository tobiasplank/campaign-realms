/**
 * Titles of the wiki entries the reader can open, for the campaign log and
 * the dashboard (log rows carry the entry's id only). Entries the reader
 * can't open stay unnamed.
 */
import type { Identity } from '../crypto/identity';
import { ensureCampaignKeys } from '../campaign/keys';
import { campaignPath } from '../campaign/invites';
import { wikiCode } from './graph';
import { loadWiki, type WikiLoad } from './store';

export const wikiTitlesOf = (wiki: WikiLoad): Map<string, string> => new Map(wiki.items.map((item) => [item.id, item.payload.title]));

export async function loadWikiTitles(campaignId: string, identity: Identity): Promise<Map<string, string>> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  return wikiTitlesOf(await loadWiki(campaignId, keys, identity));
}

/** The codex, or one of its entries */
export const codexPath = (campaignPublicId: string, contentId?: string | null): string =>
  `${campaignPath(campaignPublicId)}/codex${contentId ? `?entry=${wikiCode(contentId)}` : ''}`;
