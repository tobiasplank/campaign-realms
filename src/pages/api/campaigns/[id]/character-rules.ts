/**
 * GET: the campaign's rules for characters (ability methods, highest starting
 * level, homebrew, multiclass, advancement, free-text items), when a
 * character waits for approval and which supplies count (supplyRules.ts),
 * for its members (RLS on campaigns). The pages get them with their HTML; the local MCP
 * server reads them here (plan
 * 20261222_plan_assistant_reading_and_book_content.md, steps 2 and 6).
 * Plaintext by design: options, no campaign content.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { dbErrorResponse } from '../../../../lib/api/errors';
import { campaignApprovalMode } from '../../../../lib/campaign/approvalMode';
import { parseCharacterRules } from '../../../../lib/campaign/rules';
import { supplyRules } from '../../../../lib/campaign/supplyRules';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const { data: campaign, error } = await supabase.from('campaigns').select('character_rules, module_settings').eq('id', campaignId).maybeSingle();
  if (error) return dbErrorResponse(error, locale, 'campaigns');
  if (!campaign) return contentError('notFound', 404, locale);
  return json({ success: true, rules: parseCharacterRules(campaign.character_rules), approval: campaignApprovalMode(campaign.module_settings), supplies: supplyRules(campaign.module_settings) });
};
