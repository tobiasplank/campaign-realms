/**
 * What open fights follow of the campaign's settings, and hidden DM rolls of
 * the encounters module (S3, moved into the fight in P8.3 of plan
 * 20261219_plan_ui_feedback_round.md).
 *
 * GET    { hiddenRolls, reactionSeconds, pursuitRules } for members (RLS on
 *        campaigns), so open fights follow a change live (realtime signal on
 *        `campaigns`).
 * PATCH  { hiddenRolls } DM roles switch whether DM roles roll hidden in a
 *        fight; players are told in the fight while it is on. The other
 *        encounter options are campaign settings (/settings, `encounters`).
 *
 * The value lives in campaigns.module_settings.encounters (plaintext: no
 * campaign content, only a flag).
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { contentRequest } from '../../../../lib/campaignContent/server';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { parseEncounterSettings, withHiddenRolls } from '../../../../lib/encounters/settings';
import { campaignPursuitRules } from '../../../../lib/encounters/pursuitRules';
import { type Locale, translate } from '../../../../i18n';

const settingsError = (key: string, status: number, locale: Locale): Response => json({ success: false, error: translate(locale, `encounters.settings.errors.${key}`) }, status);

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const { data: campaign, error } = await supabase.from('campaigns').select('module_settings').eq('id', campaignId).maybeSingle();
  if (error) {
    console.error('[encounters] Reading the settings of fights failed:', error.code);
    return settingsError('loadFailed', 500, locale);
  }
  if (!campaign) return settingsError('notFound', 404, locale);
  const { hiddenRolls, reactionSeconds } = parseEncounterSettings(campaign.module_settings);
  return json({ success: true, hiddenRolls, reactionSeconds, pursuitRules: campaignPursuitRules(campaign.module_settings) });
};

export const PATCH: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const body = await readJsonObject(context.request, ['hiddenRolls'], 200);
  if (!body.ok) return settingsError('invalidRequest', body.status, locale);
  const hiddenRolls = body.value.hiddenRolls;
  if (typeof hiddenRolls !== 'boolean') return settingsError('invalidRequest', 400, locale);

  const { data: member } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (!isCampaignDm(toCampaignRole(member?.role))) return settingsError('forbidden', 403, locale);

  // Campaign rows are written by the platform; the role check above decides
  const admin = createSupabaseServiceClient();
  if (!admin) return settingsError('saveFailed', 500, locale);
  const { data: campaign } = await admin.from('campaigns').select('module_settings').eq('id', campaignId).maybeSingle();
  if (!campaign) return settingsError('notFound', 404, locale);
  const settings = withHiddenRolls(campaign.module_settings, hiddenRolls);
  const { error } = await admin.from('campaigns').update({ module_settings: settings }).eq('id', campaignId);
  if (error) {
    console.error('[encounters] Saving hidden rolls failed:', error.code);
    return settingsError('saveFailed', 500, locale);
  }
  return json({ success: true, hiddenRolls: parseEncounterSettings(settings).hiddenRolls });
};
