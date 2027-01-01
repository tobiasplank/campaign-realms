/**
 * /api/campaigns/<id>/origins: what former members signed, confirmed by DMs
 * (plan documentation/20261225_plan_account_deletion.md, section 9).
 *
 * GET           the next rows a DM's browser may confirm, with the public keys
 *               to check them; `?vouch=<ids>` those of these rows nobody
 *               confirmed in time
 * POST `{ rows }` stores the DM's signatures after checking the old and the
 *               new ones. Both sides of a transfer come together.
 */
import type { APIRoute } from 'astro';
import { apiError, dbErrorResponse } from '../../../../lib/api/errors';
import { contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { confirmRows, readSigners, rowsToConfirm } from '../../../../lib/closing/origins';
import { CONFIRM_GROUPS, parseOriginInputs } from '../../../../lib/closing/rows';
import { json, readJsonObject } from '../../../../lib/http';
import { isCampaignDm } from '../../../../lib/rbac';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { isUuid } from '../../../../lib/validate';

/** Up to CONFIRM_ROWS signatures of 4.7 KB */
const BODY_BYTES = 2_500_000;
/** What one view shows together, or the open entries of a ledger */
const VOUCH_IDS = 100;

/** The service client for a DM of the campaign, or the refusal */
async function forDm({ supabase, campaignId, userId, locale }: ContentRequest) {
  const { data, error } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (error) return dbErrorResponse(error, locale, 'closing', 'closing.errors.loadFailed');
  if (!isCampaignDm(toCampaignRole(data?.role))) return apiError(locale, 'api.forbidden', 403);
  return createSupabaseServiceClient() ?? apiError(locale, 'closing.errors.loadFailed', 503);
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const ids = context.url.searchParams.get('vouch')?.split(',');
  if (ids && (ids.length > VOUCH_IDS || !ids.every(isUuid))) return apiError(request.locale, 'api.invalidRequest', 400);
  const service = await forDm(request);
  if (service instanceof Response) return service;
  const rows = await rowsToConfirm(service, request.campaignId, CONFIRM_GROUPS, ids !== undefined, ids);
  const people = rows && (await readSigners(service, rows.flatMap((row) => [row.authorId, row.confirmedBy])));
  if (!rows || !people) return apiError(request.locale, 'closing.errors.loadFailed', 500);
  return json({ success: true, rows, signers: Object.fromEntries([...people].map(([id, person]) => [id, person.signingKeys])) });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { campaignId, userId, locale } = request;
  const service = await forDm(request);
  if (service instanceof Response) return service;
  const body = await readJsonObject(context.request, ['rows'], BODY_BYTES);
  const rows = body.ok ? parseOriginInputs(body.value.rows) : null;
  if (!rows) return apiError(locale, 'api.invalidRequest', body.ok ? 400 : body.status);
  const result = await confirmRows(service, campaignId, userId, rows);
  if (result.ok) return json({ success: true, count: result.count });
  if (result.error === 'load') return apiError(locale, 'closing.errors.loadFailed', 500);
  if (result.error === 'signature') return apiError(locale, 'closing.errors.signature', 400);
  // Changed meanwhile, or one side of a transfer alone: the next round asks anew
  if (['origin_pair', 'origin_kind', 'origin_closed'].includes(result.error.details ?? '')) return apiError(locale, 'api.conflict', 409);
  return dbErrorResponse(result.error, locale, 'closing', 'closing.errors.failed');
};
