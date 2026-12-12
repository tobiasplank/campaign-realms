/**
 * Read state of wiki entries (phase D2), per member.
 *
 * GET   { reads: [{ contentId, readAt }] } of the caller
 * POST  { contentId } marks an entry read now (public.mark_wiki_read checks
 *       membership and that the caller can read the entry)
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { UUID } from '../../../../lib/characters/server';
import { readJsonBody } from '../../../../lib/characters/wire';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import type { WikiRead } from '../../../../lib/wiki/reads';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  const { data, error } = await supabase.from('wiki_reads').select('content_id, read_at').eq('campaign_id', campaignId).eq('user_id', userId);
  if (error) return contentError('loadFailed', 500, locale);
  const reads: WikiRead[] = (data ?? []).map((row) => ({ contentId: row.content_id, readAt: row.read_at }));
  return json({ success: true, reads });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonBody(context.request, 1024);
  if (!body.ok) return contentError('invalidRequest', body.status, locale);
  const contentId = (body.value as { contentId?: unknown } | null)?.contentId;
  if (typeof contentId !== 'string' || !UUID.test(contentId)) return contentError('invalidRequest', 400, locale);
  const { data, error } = await supabase.rpc('mark_wiki_read', { p_campaign_id: campaignId, p_content_id: contentId });
  if (error) return contentWriteError(error, locale);
  return json({ success: true, readAt: data });
};
