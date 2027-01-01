/**
 * Asks before something is deleted that consists of several rows (plan
 * documentation/20261225_plan_account_deletion.md, section 9).
 *
 * POST { ids }  403 with the reason when the protection after a take-over
 *               keeps one of the rows, success when none; deletes nothing.
 *               The trigger keep_protected_content has the last word.
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../../lib/http';
import { isUuid } from '../../../../../lib/validate';
import { contentError, contentRequest, contentWriteError } from '../../../../../lib/campaignContent/server';
import { DELETABLE_IDS } from '../../../../../lib/campaignContent/wire';

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonObject(context.request, ['ids']);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const ids: unknown = body.value.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > DELETABLE_IDS || !ids.every(isUuid)) return contentError('invalidRequest', 400, locale);

  const { data, error } = await supabase.rpc('protected_content', { p_campaign_id: campaignId, p_ids: ids });
  if (error) return contentWriteError(error, locale);
  return data.length > 0 ? contentWriteError({ code: '42501', details: 'campaign_protected' }, locale) : json({ success: true });
};
