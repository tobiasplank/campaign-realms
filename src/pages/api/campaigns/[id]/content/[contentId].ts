/**
 * One content row of a campaign (phase 10.1).
 *
 * GET     the row with the caller's usable grants (RLS decides who sees it).
 * PUT     { kind, visibility, envelope, grants, holders? } creates (revision 1), updates
 *         (next revision, no grants) or re-keys (next key version with the
 *         complete grant set) in one transaction: public.save_campaign_content.
 *         The database enforces DM roles, the revision chain, the key
 *         versions of every grant, size tiers, quotas and the rate limit; the
 *         route checks shape and sizes only. Outside and inside of a document
 *         also name their `holders`, the outside also its inside (`textId`), and go through public.save_campaign_document,
 *         which refuses when a member passed the document on meanwhile.
 * DELETE  removes the row with its history and grants (DM roles); the files of
 *         a map or of a view go right after it (trigger remove_map_files); a
 *         party takes its views of maps with fog along (remove_map_views).
 */
import type { APIRoute } from 'astro';
import { againAfterDeadlock } from '../../../../../lib/api/errors';
import { json, readJsonBody } from '../../../../../lib/http';
import { UUID } from '../../../../../lib/characters/server';
import { contentError, contentRequest, contentWriteError, loadCampaignContent } from '../../../../../lib/campaignContent/server';
import { startRemoval } from '../../../../../lib/storage/removals';
import { MAX_CONTENT_BODY_BYTES, parseSaveContentBody, toSaveArgs } from '../../../../../lib/campaignContent/wire';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const contentId = context.params.contentId ?? '';
  if (!UUID.test(contentId)) return contentError('notFound', 404, locale);

  const content = await loadCampaignContent(supabase, campaignId, { id: contentId });
  if (!content) return contentError('loadFailed', 500, locale);
  if (content.length === 0) return contentError('notFound', 404, locale);
  return json({ success: true, content: content[0] });
};

export const PUT: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const contentId = context.params.contentId ?? '';
  if (!UUID.test(contentId)) return contentError('invalidRequest', 400, locale);

  const body = await readJsonBody(context.request, MAX_CONTENT_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const input = parseSaveContentBody(body.value);
  // A copy without the note of its document would outlive it: shop-papers.ts stores those
  if (!input || input.kind === 'shop_paper') return contentError('invalidEnvelope', 400, locale);
  if (input.envelope.revision === 1 && (input.envelope.keyVersion !== 1 || input.grants.length === 0)) {
    return contentError('invalidRequest', 400, locale);
  }

  const args = toSaveArgs(campaignId, contentId, input);
  const { data, error } = input.holders ? await supabase.rpc('save_campaign_document', { ...args, p_holders: input.holders, ...(input.textId ? { p_text_id: input.textId } : {}) }) : await supabase.rpc('save_campaign_content', args);
  if (error) return contentWriteError(error, locale);
  return json({ success: true, revision: data });
};

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const contentId = context.params.contentId ?? '';
  if (!UUID.test(contentId)) return contentError('invalidRequest', 400, locale);

  // A map or party takes views and figures along that a save may hold
  const { data, error } = await againAfterDeadlock(() => supabase.from('campaign_content').delete().eq('campaign_id', campaignId).eq('id', contentId).select('kind'));
  if (error) return contentWriteError(error, locale);
  if (!data?.length) return contentError('notFound', 404, locale);
  if (['map', 'map_view', 'party'].includes(data[0].kind)) startRemoval();
  return json({ success: true });
};
