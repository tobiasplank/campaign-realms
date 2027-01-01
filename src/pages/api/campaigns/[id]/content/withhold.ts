/**
 * Takes a row from players without a new signature (plan
 * documentation/20261225_plan_account_deletion.md, section 9): a former member
 * wrote it, no DM has confirmed it, and somebody may not read it any more.
 *
 * POST { id, userIds? }  DM roles; without `userIds` from all players. The
 *                        database checks the role (withhold_content).
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../../lib/http';
import { isUuid } from '../../../../../lib/validate';
import { contentError, contentRequest, contentWriteError } from '../../../../../lib/campaignContent/server';
import { MAX_CONTENT_GRANTS } from '../../../../../lib/campaignContent/wire';

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonObject(context.request, ['id', 'userIds']);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { id, userIds } = body.value;
  if (!isUuid(id)) return contentError('invalidRequest', 400, locale);
  if (userIds !== undefined && (!Array.isArray(userIds) || userIds.length === 0 || userIds.length > MAX_CONTENT_GRANTS || !userIds.every(isUuid))) return contentError('invalidRequest', 400, locale);

  const { error } = await supabase.rpc('withhold_content', { p_campaign_id: campaignId, p_content_id: id, ...(userIds ? { p_user_ids: userIds } : {}) });
  return error ? contentWriteError(error, locale) : json({ success: true });
};
