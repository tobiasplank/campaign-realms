/**
 * Body of `POST /api/campaigns/<id>/shop-rows`: the rows of one shop, each as
 * a save of campaign content sends it, and the order they book.
 */
import { MAX_CONTENT_BODY_BYTES, parseSaveContentBody, type SaveContentBody } from '../campaignContent/wire';
import { hasOnly, isObject, isUuid } from '../validate';

/** Code of the answer when the order was decided meanwhile */
export const REQUEST_DECIDED = 'request_decided';
export const MAX_SHOP_ROWS_BYTES = 2 * MAX_CONTENT_BODY_BYTES;

export type ShopRow = SaveContentBody & { id: string };

export interface ShopOrderDecision {
  distributionId: string;
  decision: 'applied' | 'declined';
}

export interface ShopRowsBody {
  /** The shop, its secret row or both */
  rows: ShopRow[];
  order?: ShopOrderDecision;
}

function parseRow(value: unknown): ShopRow | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'kind', 'visibility', 'envelope', 'grants']) || !isUuid(value.id)) return null;
  const { id, ...rest } = value;
  const body = parseSaveContentBody(rest);
  return body && (body.kind === 'shop' || body.kind === 'shop_secret') ? { id, ...body } : null;
}

export function parseShopRowsBody(value: unknown): ShopRowsBody | null {
  if (!isObject(value) || !hasOnly(value, ['rows', 'order']) || !Array.isArray(value.rows) || value.rows.length < 1 || value.rows.length > 2) return null;
  const rows = value.rows.flatMap((row: unknown) => parseRow(row) ?? []);
  if (rows.length !== value.rows.length || new Set(rows.map((row) => row.kind)).size !== rows.length) return null;
  const { order } = value;
  if (order === undefined) return { rows };
  if (!isObject(order) || !hasOnly(order, ['distributionId', 'decision']) || !isUuid(order.distributionId)) return null;
  if (order.decision !== 'applied' && order.decision !== 'declined') return null;
  return { rows, order: { distributionId: order.distributionId, decision: order.decision } };
}

/** Arguments of public.save_shop_rows */
export const toShopRowsArgs = (campaignId: string, { rows, order }: ShopRowsBody) => ({
  p_campaign_id: campaignId,
  p_rows: rows.map(({ id, kind, visibility, envelope, grants }) => ({
    id,
    kind,
    visibility,
    keyVersion: envelope.keyVersion,
    revision: envelope.revision,
    iv: envelope.iv,
    ciphertext: envelope.ct,
    signature: envelope.sig,
    grants: grants.map((grant) => ({ ...grant })),
  })),
  ...(order ? { p_distribution_id: order.distributionId, p_decision: order.decision } : {}),
});
