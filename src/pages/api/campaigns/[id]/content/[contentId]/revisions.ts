/**
 * History of one content row (plan section 7.8; DM roles via RLS).
 *
 * GET     older versions, newest first.
 * DELETE  removes the older versions and frees their storage; the current
 *         version stays.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../../../lib/http';
import { orUnread, UUID } from '../../../../../../lib/characters/server';
import { contentError, contentRequest, contentWriteError, loadContentRevisions } from '../../../../../../lib/campaignContent/server';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const contentId = context.params.contentId ?? '';
  if (!UUID.test(contentId)) return contentError('notFound', 404, locale);
  // Without its authors' keys a version would look forged, so this is all or nothing
  const revisions = await orUnread(loadContentRevisions(supabase, campaignId, contentId));
  return revisions ? json({ success: true, revisions }) : contentError('loadFailed', 500, locale);
};

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const contentId = context.params.contentId ?? '';
  if (!UUID.test(contentId)) return contentError('invalidRequest', 400, locale);

  const { data, error } = await supabase
    .from('campaign_content_revisions')
    .delete()
    .eq('campaign_id', campaignId)
    .eq('content_id', contentId)
    .select('revision');
  if (error) return contentWriteError(error, locale);
  return json({ success: true, deleted: data?.length ?? 0 });
};
