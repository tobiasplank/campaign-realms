/**
 * GET: the campaign's rules for characters (ability methods, highest starting
 * level, homebrew, multiclass, advancement, free-text items) for its members
 * (RLS on campaigns). The pages get them with their HTML; the local MCP
 * server reads them here (plan
 * 20261222_plan_assistant_reading_and_book_content.md, steps 2 and 6).
 * Plaintext by design: options, no campaign content.
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { dbErrorResponse } from '../../../../lib/api/errors';
import { parseCharacterRules } from '../../../../lib/campaign/rules';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const { data: campaign, error } = await supabase.from('campaigns').select('character_rules').eq('id', campaignId).maybeSingle();
  if (error) return dbErrorResponse(error, locale, 'campaigns');
  if (!campaign) return contentError('notFound', 404, locale);
  return json({ success: true, rules: parseCharacterRules(campaign.character_rules) });
};
