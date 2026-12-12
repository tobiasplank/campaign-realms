/**
 * A DM role undid a shop trade or moved a travelling merchant (phase H):
 * writes the campaign log entry. Everything else about the shop stays
 * encrypted; the server checks the DM role and that shop and character
 * belong to the campaign.
 *
 * POST { shopId: uuid, event: 'shop.undone' | 'shop.moved', characterId: uuid | null }
 */
import type { APIRoute } from 'astro';
import { json } from '../../../../lib/http';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';

const EVENTS = ['shop.undone', 'shop.moved'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = (await context.request.json().catch(() => null)) as Record<string, unknown> | null;
  const shopId = body?.shopId;
  const event = body?.event;
  const characterId = body?.characterId ?? null;
  if (typeof shopId !== 'string' || !UUID.test(shopId) || !EVENTS.includes(event as (typeof EVENTS)[number]) || (characterId !== null && (typeof characterId !== 'string' || !UUID.test(characterId)))) {
    return contentError('invalidRequest', 400, locale);
  }
  const { error } = await supabase.rpc('log_shop_event', { p_campaign_id: campaignId, p_shop_id: shopId, p_event: event as string, p_character_id: characterId as string });
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
