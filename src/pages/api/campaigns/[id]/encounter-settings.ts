/**
 * Options of the encounters module (phase E6).
 *
 * PATCH  { lootMode } sets the loot mode new encounters start with (DM roles).
 *
 * The options live in campaigns.module_settings.encounters (plaintext: no
 * campaign content, only a mode name).
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { readJsonBody } from '../../../../lib/characters/wire';
import { contentRequest } from '../../../../lib/campaignContent/server';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { LOOT_MODES, type LootMode } from '../../../../lib/encounters/prepared';
import { parseEncounterSettings } from '../../../../lib/encounters/settings';
import type { Json } from '../../../../types/database.types';
import { type Locale, translate } from '../../../../i18n';

const settingsError = (key: string, status: number, locale: Locale): Response => json({ success: false, error: translate(locale, `encounters.settings.errors.${key}`) }, status);

export const PATCH: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;

  const body = await readJsonBody(context.request, 1000);
  if (!body.ok) return settingsError('invalidRequest', body.status, locale);
  const lootMode = (body.value as Record<string, unknown> | null)?.lootMode;
  if (!(LOOT_MODES as readonly unknown[]).includes(lootMode)) return settingsError('invalidRequest', 400, locale);

  const { data: member } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (!isCampaignDm(toCampaignRole(member?.role))) return settingsError('forbidden', 403, locale);

  // Campaign rows are written by the platform; the role check above decides
  const admin = createSupabaseServiceClient();
  if (!admin) return settingsError('saveFailed', 500, locale);
  const { data: campaign } = await admin.from('campaigns').select('module_settings').eq('id', campaignId).maybeSingle();
  if (!campaign) return settingsError('notFound', 404, locale);
  const current = campaign.module_settings && typeof campaign.module_settings === 'object' && !Array.isArray(campaign.module_settings) ? campaign.module_settings : {};
  const settings: { [key: string]: Json | undefined } = { ...current, encounters: { lootMode: lootMode as LootMode } };
  const { error } = await admin.from('campaigns').update({ module_settings: settings }).eq('id', campaignId);
  if (error) {
    console.error('[encounters] Saving the settings failed:', error.code, error.message);
    return settingsError('saveFailed', 500, locale);
  }
  return json({ success: true, settings: parseEncounterSettings(settings) });
};
