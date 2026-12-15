/**
 * PUT { level }: from which severity log entries notify the caller
 * (error, warning, info or none). Only DM roles receive log notifications.
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../../../lib/http';
import { objectWith } from '../../../../../lib/validate';
import { contentError, contentRequest, contentWriteError } from '../../../../../lib/campaignContent/server';
import { isLogNotifyLevel } from '../../../../../lib/campaign/logs';

export const PUT: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = objectWith(await readJsonOrNull(context.request), ['level']);
  if (!body || !isLogNotifyLevel(body.level)) return contentError('invalidRequest', 400, locale);
  const { error } = await supabase.rpc('set_log_notify_level', { p_campaign_id: campaignId, p_level: body.level });
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
