/**
 * POST /api/campaigns/<id>/owner: the owner passes the gold crown on to
 * another DM, who already holds the DM key.
 * Body: `{ newOwnerId, previousRole, becomeDeputy }`: the role the former
 * owner keeps, and whether they carry the silver crown afterwards. The
 * database function checks everything and changes it in one transaction.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isUuid } from '../../../../lib/validate';
import { apiError, dbErrorResponse } from '../../../../lib/api/errors';
import { contentRequest } from '../../../../lib/campaignContent/server';
import { isTransferPreviousRole } from '../../../../lib/campaign/roles';

const DETAILS: Record<string, [key: string, status: number]> = {
  forbidden: ['forbidden', 403],
  invalid_target: ['invalidTarget', 400],
  invalid_role: ['invalidRole', 400],
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale } = request;

  const body = await readJsonObject(context.request, ['newOwnerId', 'previousRole', 'becomeDeputy'], 1_000);
  if (!body.ok) return apiError(locale, 'api.invalidRequest', body.status);
  const { newOwnerId, previousRole, becomeDeputy } = body.value;
  if (!isUuid(newOwnerId)) return apiError(locale, 'crowns.errors.invalidTarget', 400);
  if (!isTransferPreviousRole(previousRole)) return apiError(locale, 'crowns.errors.invalidRole', 400);
  if (typeof becomeDeputy !== 'boolean') return apiError(locale, 'api.invalidRequest', 400);

  const { error } = await supabase.rpc('transfer_campaign_ownership', {
    p_campaign_id: campaignId,
    p_new_owner_id: newOwnerId,
    p_previous_role: previousRole,
    p_become_deputy: becomeDeputy,
  });
  if (!error) return json({ success: true });
  if (error.details === 'last_key_holder') return apiError(locale, 'players.members.errors.lastKeyHolder', 409);
  const known = error.details ? DETAILS[error.details] : undefined;
  return known ? apiError(locale, `crowns.errors.${known[0]}`, known[1]) : dbErrorResponse(error, locale, 'crowns', 'crowns.errors.failed');
};
