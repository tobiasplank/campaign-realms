/**
 * GET /api/campaigns/<id>/offers: trades, gifts and repairs that wait for an
 * answer of the caller's own characters, by plain ids
 * (src/lib/campaign/offersServer.ts). Row level security decides what is read;
 * without a character in the campaign the list is empty.
 */
import type { APIRoute } from 'astro';
import { logApiError } from '../../../../lib/api/errors';
import { loadWaitingOffers } from '../../../../lib/campaign/offersServer';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { json } from '../../../../lib/http';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  try {
    return json({ success: true, offers: await loadWaitingOffers(request.supabase, request.campaignId, request.userId) });
  } catch (err) {
    logApiError('offers', 'Loading waiting offers failed', err);
    return contentError('loadFailed', 500, request.locale);
  }
};
