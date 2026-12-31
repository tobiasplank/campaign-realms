/**
 * The text of a codex article, for the codex tools and for entries of the
 * world register that get theirs in the same step (places and organizations,
 * stage 4). Both sides name each other by the entry: it is stored first with
 * the article's id, so an open page of a DM never makes a second one.
 */
import { InputError } from '../input';
import type { AiStage } from '../../../src/lib/campaignContent/aiMark';
import { clip } from '../../../src/lib/validate';
import { markdownToDoc } from '../../../src/lib/textImport/markdown';
import { parseWikiDoc, type WikiDoc } from '../../../src/lib/wiki/doc';
import { cleanWikiPayload, newWikiPayload, WIKI_LIMITS, type WikiType } from '../../../src/lib/wiki/entry';
import { fetchWikiRecipients, loadWiki, saveWikiEntry } from '../../../src/lib/wiki/store';
import type { OpenCampaign } from '../session';

export function articleDoc(markdown: string): WikiDoc {
  const doc = parseWikiDoc(markdownToDoc(markdown));
  if (!doc) throw new InputError('The text is too long or uses formatting the codex does not support.');
  return doc;
}

export interface NewArticle {
  id: string;
  title: string;
  type: WikiType;
  summary: string;
  doc: WikiDoc;
  visibility: 'gm' | 'party';
  ai: AiStage;
}

export async function storeArticle(open: OpenCampaign, { id, title, type, summary, doc, visibility, ai }: NewArticle): Promise<void> {
  const [wiki, recipients] = await Promise.all([loadWiki(open.summary.id, open.keys, open.identity), fetchWikiRecipients(open.summary.id, open.identity)]);
  const short = clip(summary, WIKI_LIMITS.summary);
  const payload = cleanWikiPayload({ ...newWikiPayload(id, clip(title, WIKI_LIMITS.title)), type, ...(short ? { summary: short } : {}), doc, ai }, id);
  await saveWikiEntry({ campaignId: open.summary.id, payload, visibility, previous: null, id, reserved: wiki.fragmentIds }, recipients, open.keys, open.identity);
}
