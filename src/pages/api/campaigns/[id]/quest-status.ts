/**
 * A DM role changed the status of a quest (phase Q): writes the campaign
 * log entry. The status itself stays encrypted in the quest; the server
 * checks the DM role and that the quest belongs to the campaign.
 *
 * POST { questId: uuid, status: 'offered' | 'accepted' or an ending (`QUEST_ENDINGS`) }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull } from '../../../../lib/http';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { QUEST_ENDINGS } from '../../../../lib/quests/quest';
import { UUID, objectWith } from '../../../../lib/validate';

// `void` and `expired` still come from pages opened before they were taken out
const STATUSES = ['offered', 'accepted', ...QUEST_ENDINGS, 'void', 'expired'] as const;

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = objectWith(await readJsonOrNull(context.request), ['questId', 'status']);
  const questId = body?.questId;
  const status = body?.status;
  if (typeof questId !== 'string' || !UUID.test(questId) || !STATUSES.includes(status as (typeof STATUSES)[number])) return contentError('invalidRequest', 400, locale);
  const { error } = await supabase.rpc('log_quest_status', { p_campaign_id: campaignId, p_content_id: questId, p_status: status as string });
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
