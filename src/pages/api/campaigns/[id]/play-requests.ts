/**
 * GET /api/campaigns/<id>/play-requests: which own characters have changes of
 * DM roles waiting (src/components/campaign/workspace/OwnValues.tsx), in one
 * answer for all of them. Ids only; the requests themselves are read per
 * character (api/characters/[id]/play-requests.ts).
 */
import type { APIRoute } from 'astro';
import { logApiError } from '../../../../lib/api/errors';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { json } from '../../../../lib/http';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { data, error } = await request.supabase
    .from('characters')
    .select('id, character_play_requests!inner(kind)')
    .eq('campaign_id', request.campaignId)
    .eq('owner_id', request.userId)
    .eq('character_play_requests.kind', 'change')
    .limit(1, { referencedTable: 'character_play_requests' });
  if (error) {
    logApiError('play', 'Loading waiting changes failed', error);
    return contentError('loadFailed', 500, request.locale);
  }
  return json({ success: true, characters: data.map(({ id }) => id) });
};
