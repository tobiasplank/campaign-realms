/** Server side of rowsWire.ts: the strict parser and the arguments of public.save_shop_rows */
import { characterEntryJson, isCharacterEntry } from '../campaign/inventoryEntryCheck';
import { MAX_CONTENT_BODY_BYTES, MAX_CONTENT_GRANTS, parseSaveContentBody } from '../campaignContent/wire';
import { hasOnly, isObject, isUuid } from '../validate';
import type { CampaignContentKind } from '../../types/database.types';
import { MAX_MOVED_PAPERS, type KnownRow, type ShopPaperCopyBody, type ShopPaperRows, type ShopRow, type ShopRowsBody } from './rowsWire';

/** Two rows, an entry of at most 64 KiB and room for one paper of the largest size with its three rows */
export const MAX_SHOP_ROWS_BYTES = 5 * MAX_CONTENT_BODY_BYTES + 100_000;

function parseRow(value: unknown, kinds: readonly CampaignContentKind[], more: readonly string[] = []): ShopRow | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'kind', 'visibility', 'envelope', 'grants', ...more]) || !isUuid(value.id)) return null;
  const { id, ...rest } = value;
  const body = parseSaveContentBody(rest);
  return body && kinds.includes(body.kind) ? { id, ...body } : null;
}

const SHOP_ROWS = ['shop', 'shop_secret'] as const;

function parsePaper(value: unknown): ShopPaperRows | null {
  if (!isObject(value) || !hasOnly(value, ['outside', 'inside', 'place', 'drop'])) return null;
  const outside = parseRow(value.outside, ['document'], ['holders', 'textId']);
  const inside = parseRow(value.inside, ['document_text'], ['holders']);
  const place = value.place === undefined ? undefined : parseRow(value.place, ['document_place']);
  const { drop } = value;
  if (!outside || !inside || place === null || outside.textId !== inside.id || !Array.isArray(drop) || drop.length > MAX_CONTENT_GRANTS || !drop.every(isUuid)) return null;
  return { outside, inside, ...(place ? { place } : {}), drop };
}

function parsePapers(value: unknown): ShopPaperRows[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MOVED_PAPERS) return null;
  const papers = value.flatMap((paper: unknown) => parsePaper(paper) ?? []);
  return papers.length === value.length && new Set(papers.map((paper) => paper.outside.id)).size === papers.length ? papers : null;
}

export function parseShopRowsBody(value: unknown): ShopRowsBody | null {
  if (!isObject(value) || !hasOnly(value, ['rows', 'order', 'entry', 'papers']) || !Array.isArray(value.rows) || value.rows.length < 1 || value.rows.length > 2) return null;
  const rows = value.rows.flatMap((row: unknown) => parseRow(row, SHOP_ROWS) ?? []);
  if (rows.length !== value.rows.length || new Set(rows.map((row) => row.kind)).size !== rows.length) return null;
  const { order, entry } = value;
  if (entry !== undefined && (!isCharacterEntry(entry) || !rows.some((row) => row.kind === 'shop_secret'))) return null;
  const papers = value.papers === undefined ? undefined : parsePapers(value.papers);
  if (papers === null || (papers && !rows.some((row) => row.kind === 'shop_secret'))) return null;
  const body: ShopRowsBody = { rows, ...(entry === undefined ? {} : { entry }), ...(papers ? { papers } : {}) };
  if (order === undefined) return body;
  if (!isObject(order) || !hasOnly(order, ['distributionId', 'decision']) || !isUuid(order.distributionId)) return null;
  if ((order.decision !== 'applied' && order.decision !== 'declined') || (papers && order.decision === 'declined')) return null;
  return { ...body, order: { distributionId: order.distributionId, decision: order.decision } };
}

/** The text of a paper and its picture */
export const MAX_SHOP_PAPER_BYTES = 2 * MAX_CONTENT_BODY_BYTES;

const parseKnown = (value: unknown): KnownRow | null =>
  isObject(value) && hasOnly(value, ['id', 'revision']) && isUuid(value.id) && typeof value.revision === 'number' && Number.isInteger(value.revision) && value.revision > 0 ? { id: value.id, revision: value.revision } : null;

export function parseShopPaperBody(value: unknown): ShopPaperCopyBody | null {
  if (!isObject(value) || !hasOnly(value, ['shop', 'document', 'text', 'rows']) || !Array.isArray(value.rows) || value.rows.length < 1 || value.rows.length > 2) return null;
  const [shop, document, text] = [value.shop, value.document, value.text].map(parseKnown);
  const rows = value.rows.flatMap((row: unknown) => parseRow(row, ['shop_paper']) ?? []);
  if (!shop || !document || !text || rows.length !== value.rows.length || new Set(rows.map((row) => row.id)).size !== rows.length) return null;
  // Always new: a copy is never changed, only replaced
  return rows.every((row) => row.envelope.revision === 1 && row.visibility !== 'gm') ? { shop, document, text, rows } : null;
}

const rowJson = ({ id, kind, visibility, envelope, grants, holders, textId }: ShopRow) => ({
  id,
  kind,
  visibility,
  keyVersion: envelope.keyVersion,
  revision: envelope.revision,
  iv: envelope.iv,
  ciphertext: envelope.ct,
  signature: envelope.sig,
  grants: grants.map((grant) => ({ ...grant })),
  ...(holders ? { holders } : {}),
  ...(textId ? { textId } : {}),
});

/** Arguments of public.save_shop_rows */
export const toShopRowsArgs = (campaignId: string, { rows, order, entry, papers }: ShopRowsBody) => ({
  p_campaign_id: campaignId,
  p_rows: rows.map(rowJson),
  ...(order ? { p_distribution_id: order.distributionId, p_decision: order.decision } : {}),
  ...(entry ? { p_entry: characterEntryJson(entry) } : {}),
  ...(papers ? { p_papers: papers.map(({ outside, inside, place, drop }) => ({ outside: rowJson(outside), inside: rowJson(inside), ...(place ? { place: rowJson(place) } : {}), drop })) } : {}),
});

/** Arguments of public.save_shop_paper */
export const toShopPaperArgs = (campaignId: string, { shop, document, text, rows }: ShopPaperCopyBody) => ({
  p_campaign_id: campaignId,
  p_shop: { ...shop },
  p_document: { ...document },
  p_text: { ...text },
  p_rows: rows.map(rowJson),
});
