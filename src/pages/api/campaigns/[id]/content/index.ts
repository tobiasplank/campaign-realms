/**
 * Campaign content of one campaign (plan section 7, phase 10.1).
 *
 * GET  ?kind=commoner,note  the content the caller may read (RLS), with the grants
 *      of the current key version the caller may use and the authors'
 *      public signing keys. Decryption happens in the browser.
 *
 * Saving goes through PUT /api/campaigns/<id>/content/<content id>, because
 * the client chooses the id of new content (it is part of the AAD).
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../../lib/http';
import { contentError, contentRequest, loadCampaignContent } from '../../../../../lib/campaignContent/server';
import { toCampaignContentKind, type CampaignContentKind } from '../../../../../types/database.types';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const kinds: CampaignContentKind[] = [];
  const filter = context.url.searchParams.get('kind');
  if (filter) {
    for (const value of filter.split(',')) {
      const kind = toCampaignContentKind(value);
      if (!kind) return contentError('invalidRequest', 400, locale);
      if (!kinds.includes(kind)) kinds.push(kind);
    }
  }

  const content = await loadCampaignContent(supabase, campaignId, { kinds });
  if (!content) return contentError('loadFailed', 500, locale);
  return json({ success: true, content });
};
