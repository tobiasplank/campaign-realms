/**
 * /api/campaigns/<id>/takeover: a campaign whose owner deleted their account
 * (plan documentation/20261225_plan_account_deletion.md, section 9).
 *
 * POST  takes it over. The database checks who may and when. The layout of
 *       the campaign's pages reads the deadlines.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { againAfterDeadlock, apiError, dbErrorResponse } from '../../../../lib/api/errors';
import { contentRequest } from '../../../../lib/campaignContent/server';

const DETAILS: Record<string, [key: string, status: number]> = {
  forbidden: ['takeoverForbidden', 403],
  campaign_owned: ['takeoverTaken', 409],
  takeover_later: ['takeoverLater', 409],
  owned_campaigns: ['ownedCampaigns', 413],
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale } = request;
  const { data, error } = await againAfterDeadlock(() => supabase.rpc('take_over_campaign', { p_campaign_id: campaignId }));
  if (!error) return json({ success: true, protectedUntil: data });
  const known = error.details ? DETAILS[error.details] : undefined;
  return known ? apiError(locale, `closing.errors.${known[0]}`, known[1]) : dbErrorResponse(error, locale, 'closing', 'closing.errors.takeoverFailed');
};
