/**
 * Both rows of a shop in one step, with the decision of an order when it is
 * booked (documentation/rules/shops.md, [DOM-SHOPS]): stock, cash and journal
 * count only together with the decision, so an order is booked once however
 * many devices try. An entry of the DM role (repaired items back, an undo) is
 * recorded in the same step, and so are the papers that change hands with it. Ciphertext only; the database checks the DM role, the
 * order and the revisions (public.save_shop_rows).
 *
 * POST { rows: [{ id, kind, visibility, envelope, grants }, ...], order?: { distributionId, decision }, entry?: <sealed inventory entry>, papers?: [{ outside, inside, place?, drop }, ...] }
 *
 * 404 with the code `request_decided`: the order was decided meanwhile and
 * nothing was stored. 409: a row changed meanwhile, the order still waits.
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { translate } from '../../../../i18n';
import { MAX_SHOP_ROWS_BYTES, parseShopRowsBody, toShopRowsArgs } from '../../../../lib/shops/rowsServer';
import { REQUEST_DECIDED } from '../../../../lib/shops/rowsWire';

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonBody(context.request, MAX_SHOP_ROWS_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const input = parseShopRowsBody(body.value);
  if (!input) return contentError('invalidEnvelope', 400, locale);

  const { error } = await supabase.rpc('save_shop_rows', toShopRowsArgs(campaignId, input));
  if (error?.details === 'request_not_found') return json({ success: false, error: translate(locale, 'shops.decisions.gone'), code: REQUEST_DECIDED }, 404);
  if (error) return contentWriteError(error, locale);
  return json({ success: true });
};
