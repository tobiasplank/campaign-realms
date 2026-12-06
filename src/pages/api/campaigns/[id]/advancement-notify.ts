/**
 * A DM role awarded XP or granted a level (plan 20261206_plan_level_up.md,
 * step L8): the owners of the named characters are notified. The ledger
 * itself is encrypted; the server only learns which characters received an
 * entry, never amounts. The function checks the DM role and that the
 * characters belong to the campaign.
 *
 * POST { kind: 'xp_awarded' | 'level_granted', characterIds: uuid[] }
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';

const KINDS = ['xp_awarded', 'level_granted'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_CHARACTERS = 200;

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = (await context.request.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = body?.kind;
  const ids = body?.characterIds;
  if (!KINDS.includes(kind as (typeof KINDS)[number]) || !Array.isArray(ids) || ids.length === 0 || ids.length > MAX_CHARACTERS) {
    return contentError('invalidRequest', 400, locale);
  }
  if (!ids.every((id) => typeof id === 'string' && UUID.test(id))) return contentError('invalidRequest', 400, locale);
  const { error } = await supabase.rpc('notify_advancement', { p_campaign_id: campaignId, p_character_ids: [...new Set(ids as string[])], p_kind: kind as string });
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
