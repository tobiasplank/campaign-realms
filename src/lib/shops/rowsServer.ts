/** Server side of rowsWire.ts: the strict parser and the arguments of public.save_shop_rows */
import { characterEntryJson, isCharacterEntry } from '../campaign/inventoryEntryCheck';
import { MAX_CONTENT_BODY_BYTES, parseSaveContentBody } from '../campaignContent/wire';
import { hasOnly, isObject, isUuid } from '../validate';
import type { ShopRow, ShopRowsBody } from './rowsWire';

/** Two rows and an entry of at most 64 KiB */
export const MAX_SHOP_ROWS_BYTES = 2 * MAX_CONTENT_BODY_BYTES + 100_000;

function parseRow(value: unknown): ShopRow | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'kind', 'visibility', 'envelope', 'grants']) || !isUuid(value.id)) return null;
  const { id, ...rest } = value;
  const body = parseSaveContentBody(rest);
  return body && (body.kind === 'shop' || body.kind === 'shop_secret') ? { id, ...body } : null;
}

export function parseShopRowsBody(value: unknown): ShopRowsBody | null {
  if (!isObject(value) || !hasOnly(value, ['rows', 'order', 'entry']) || !Array.isArray(value.rows) || value.rows.length < 1 || value.rows.length > 2) return null;
  const rows = value.rows.flatMap((row: unknown) => parseRow(row) ?? []);
  if (rows.length !== value.rows.length || new Set(rows.map((row) => row.kind)).size !== rows.length) return null;
  const { order, entry } = value;
  if (entry !== undefined && (!isCharacterEntry(entry) || !rows.some((row) => row.kind === 'shop_secret'))) return null;
  const body: ShopRowsBody = { rows, ...(entry === undefined ? {} : { entry }) };
  if (order === undefined) return body;
  if (!isObject(order) || !hasOnly(order, ['distributionId', 'decision']) || !isUuid(order.distributionId)) return null;
  if (order.decision !== 'applied' && order.decision !== 'declined') return null;
  return { ...body, order: { distributionId: order.distributionId, decision: order.decision } };
}

/** Arguments of public.save_shop_rows */
export const toShopRowsArgs = (campaignId: string, { rows, order, entry }: ShopRowsBody) => ({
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
  ...(entry ? { p_entry: characterEntryJson(entry) } : {}),
});
