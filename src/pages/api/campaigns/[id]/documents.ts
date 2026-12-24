/**
 * Seals of documents (plan 20261221_plan_next_stage/07, phase 2). Plaintext
 * ids only; the texts are campaign content and are saved there. The database
 * checks who may seal (DM roles, writers their own documents before they give
 * them away) and who may break (everyone who holds the document).
 *
 * GET                                       seals the caller may see (RLS)
 * POST { action: 'seal' | 'break', textId }  answers the seal as it is stored
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { allPages } from '../../../../lib/api/paging';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { isUuid } from '../../../../lib/validate';

const SEAL_COLUMNS = 'text_id, sealed_at, broken_by, broken_at';
const toSeal = (row: { text_id: string; sealed_at: string; broken_by: string | null; broken_at: string | null }) => ({ textId: row.text_id, sealedAt: row.sealed_at, brokenAt: row.broken_at, brokenBy: row.broken_by });

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const rows = await allPages('documents', (from, to) => supabase.from('campaign_document_seals').select(SEAL_COLUMNS).eq('campaign_id', campaignId).order('text_id').range(from, to));
  if (!rows) return contentError('loadFailed', 500, locale);
  return json({ success: true, seals: rows.map(toSeal) });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonObject(context.request, ['action', 'textId']);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { action, textId } = body.value;
  if (!isUuid(textId) || (action !== 'seal' && action !== 'break')) return contentError('invalidRequest', 400, locale);

  const args = { p_campaign_id: campaignId, p_text_id: textId };
  const { error } = action === 'seal' ? await supabase.rpc('seal_campaign_document', args) : await supabase.rpc('break_campaign_document_seal', args);
  if (error) return contentWriteError(error, locale);
  const { data, error: loadError } = await supabase.from('campaign_document_seals').select(SEAL_COLUMNS).eq('campaign_id', campaignId).eq('text_id', textId).maybeSingle();
  if (loadError) return contentWriteError(loadError, locale);
  return json({ success: true, seal: data ? toSeal(data) : null });
};
