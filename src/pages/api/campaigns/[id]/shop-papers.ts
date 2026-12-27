/**
 * Stores what those who see a shop may read of a paper without a seal before
 * they buy it (documentation/rules/shops.md, [DOM-SHOPS]). Ciphertext only;
 * the database checks the DM role, that shop and document are still as the
 * page knows them, and that the copy goes to the readers of the shop and
 * nobody else (public.save_shop_paper). It removes the copy by itself.
 *
 * POST { shop: { id, revision }, document: { id, revision }, text: { id, revision }, rows: [{ id, kind, visibility, envelope, grants }, ...] }
 *
 * 409: something changed meanwhile, or the copy is there already.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { MAX_SHOP_PAPER_BYTES, parseShopPaperBody, toShopPaperArgs } from '../../../../lib/shops/rowsServer';

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonBody(context.request, MAX_SHOP_PAPER_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const input = parseShopPaperBody(body.value);
  if (!input) return contentError('invalidEnvelope', 400, locale);
  const { error } = await supabase.rpc('save_shop_paper', toShopPaperArgs(campaignId, input));
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
