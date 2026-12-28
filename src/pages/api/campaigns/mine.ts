/**
 * GET /api/campaigns/mine: the campaigns of the signed-in member with id,
 * public id, title, role, modules and whether the assistant is switched on
 * (plaintext by design, see [SEC-1]). The local MCP server lists campaigns
 * with it (plan 20261215_plan_claude_mcp_server.md, M1); RLS decides.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { apiError, dbErrorResponse } from '../../../lib/api/errors';
import { json } from '../../../lib/http';
import { campaignRoleOf } from '../../../lib/campaign/roles';
import { parseCampaignModules } from '../../../lib/campaign/modules';
import { assistantEnabled } from '../../../lib/campaign/assistant';

/** Installed assistants refuse a switch they don't know (`modulesWire`, mcp/src/session.ts up to 2026-12-27), and they need no table */
function assistantModules(stored: Parameters<typeof parseCampaignModules>[0]) {
  const { presentation: _presentation, ...modules } = parseCampaignModules(stored);
  return modules;
}

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const locale = context.locals.locale;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return apiError(locale, 'api.unauthenticated', 401);

  const { data: rows, error } = await supabase.from('campaign_members').select('campaign_id, role').eq('user_id', user.id);
  if (error) return dbErrorResponse(error, locale, 'campaigns');
  const { data: owned, error: ownedError } = await supabase.from('campaigns').select('id').eq('owner_id', user.id);
  if (ownedError) return dbErrorResponse(ownedError, locale, 'campaigns');
  const ids = [...new Set([...rows.map((row) => row.campaign_id), ...owned.map((row) => row.id)])];
  if (ids.length === 0) return json({ success: true, campaigns: [] });

  const { data: campaigns, error: campaignError } = await supabase
    .from('campaigns')
    .select('id, public_id, title, owner_id, modules, module_settings')
    .in('id', ids)
    .order('created_at', { ascending: false });
  if (campaignError) return dbErrorResponse(campaignError, locale, 'campaigns');

  return json({
    success: true,
    campaigns: campaigns.map((campaign) => ({
      id: campaign.id,
      publicId: campaign.public_id,
      title: campaign.title,
      role: campaignRoleOf(campaign.owner_id, user.id, rows.find((row) => row.campaign_id === campaign.id)?.role) ?? 'player',
      modules: assistantModules(campaign.modules),
      assistant: assistantEnabled(campaign.module_settings),
    })),
  });
};
