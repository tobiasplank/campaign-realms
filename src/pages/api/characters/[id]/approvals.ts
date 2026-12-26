/**
 * GET /api/characters/<id>/approvals: the character's approval history in its
 * campaign.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { answerLoad, characterRequest, errorResponse, loadApprovals, UUID } from '../../../../lib/characters/server';

/**
 * GET: the DM approvals of a character, for live updates of the character
 * page (phase F3). RLS limits them to the owner and campaign members.
 */
export const GET: APIRoute = async (context) => {
  const request = await characterRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;

  const characterId = context.params.id ?? '';
  if (!UUID.test(characterId)) return errorResponse('notFound', 404, locale);

  return answerLoad(locale, async () => {
    const approvals = await loadApprovals(supabase, [characterId], true);
    return json({ success: true, approvals: approvals.get(characterId) ?? [] });
  });
};
