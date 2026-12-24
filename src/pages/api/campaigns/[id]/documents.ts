/**
 * Seals of documents and the steps of members with them (plan
 * 20261221_plan_next_stage/07, phases 2 and 3). Plaintext ids and wrapped
 * keys only; the texts are campaign content and are saved there. The database
 * checks who may seal (DM roles, writers their own documents before they give
 * them away), who may break (everyone who holds the document) and who may
 * pass a document on (whoever holds it).
 *
 * GET                                       seals, last steps and own keys of
 *                                           sealed insides (RLS)
 * POST { action: 'seal' | 'break', textId }  answers the seal as it is stored
 * POST { action: 'pass', ... }               one step (lib/documents/handover.ts)
 * POST { action: 'drop-passages', passageIds }  gives up own keys of passages
 */
import type { APIRoute } from 'astro';
import { json, readJsonBody } from '../../../../lib/http';
import { allPages, idChunks } from '../../../../lib/api/paging';
import { contentError, contentRequest, contentWriteError, type ContentRequest } from '../../../../lib/campaignContent/server';
import { MAX_CONTENT_BODY_BYTES } from '../../../../lib/campaignContent/wire';
import { byteaToBase64 } from '../../../../lib/characters/wire';
import { parsePassBody, parsePassageIds, toPassArgs } from '../../../../lib/documents/handover';
import { isObject, isUuid, objectWith } from '../../../../lib/validate';

const SEAL_COLUMNS = 'text_id, sealed_at, broken_by, broken_at';
const toSeal = (row: { text_id: string; sealed_at: string; broken_by: string | null; broken_at: string | null }) => ({ textId: row.text_id, sealedAt: row.sealed_at, brokenAt: row.broken_at, brokenBy: row.broken_by });

/** The caller's keys of insides the server holds back: without them a sealed document could not be passed on */
async function sealedKeys({ supabase, campaignId, userId }: ContentRequest, textIds: readonly string[]) {
  const parts = await Promise.all(
    idChunks(textIds).map((chunk) =>
      allPages('documents', (from, to) =>
        supabase.from('campaign_content_key_grants').select('content_id, key_version, wrapped_key').eq('campaign_id', campaignId).eq('recipient_kind', 'user').eq('recipient_id', userId).in('content_id', chunk).order('id').range(from, to),
      ),
    ),
  );
  if (parts.some((part) => part === null)) return null;
  // While a Dungeon Master renews a key two versions can lie side by side for a moment
  const newest = new Map<string, { textId: string; keyVersion: number; wrappedKey: string }>();
  for (const row of parts.flatMap((part) => part ?? [])) {
    const wrappedKey = byteaToBase64(row.wrapped_key);
    if (wrappedKey && row.key_version > (newest.get(row.content_id)?.keyVersion ?? 0)) newest.set(row.content_id, { textId: row.content_id, keyVersion: row.key_version, wrappedKey });
  }
  return [...newest.values()];
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const [seals, steps] = await Promise.all([
    allPages('documents', (from, to) => supabase.from('campaign_document_seals').select(SEAL_COLUMNS).eq('campaign_id', campaignId).order('text_id').range(from, to)),
    allPages('documents', (from, to) => supabase.from('campaign_document_steps').select('document_id, step_by, stepped_at, place_id').eq('campaign_id', campaignId).order('document_id').range(from, to)),
  ]);
  if (!seals || !steps) return contentError('loadFailed', 500, locale);
  const keys = await sealedKeys(request, seals.filter((row) => row.broken_at === null).map((row) => row.text_id));
  if (!keys) return contentError('loadFailed', 500, locale);
  return json({ success: true, seals: seals.map(toSeal), steps: steps.map((row) => ({ documentId: row.document_id, by: row.step_by, at: row.stepped_at, placeId: row.place_id })), sealedKeys: keys });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonBody(context.request, MAX_CONTENT_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const action = isObject(body.value) ? body.value.action : undefined;

  if (action === 'pass') {
    const step = parsePassBody(body.value);
    if (!step) return contentError('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('pass_campaign_document', toPassArgs(campaignId, step));
    return error ? contentWriteError(error, locale) : json({ success: true });
  }
  if (action === 'drop-passages') {
    const ids = parsePassageIds(objectWith(body.value, ['action', 'passageIds'])?.passageIds);
    if (!ids) return contentError('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('drop_own_passages', { p_campaign_id: campaignId, p_passage_ids: ids });
    return error ? contentWriteError(error, locale) : json({ success: true });
  }

  const textId = objectWith(body.value, ['action', 'textId'])?.textId;
  if (!isUuid(textId) || (action !== 'seal' && action !== 'break')) return contentError('invalidRequest', 400, locale);
  const args = { p_campaign_id: campaignId, p_text_id: textId };
  const { error } = action === 'seal' ? await supabase.rpc('seal_campaign_document', args) : await supabase.rpc('break_campaign_document_seal', args);
  if (error) return contentWriteError(error, locale);
  const { data, error: loadError } = await supabase.from('campaign_document_seals').select(SEAL_COLUMNS).eq('campaign_id', campaignId).eq('text_id', textId).maybeSingle();
  if (loadError) return contentWriteError(loadError, locale);
  return json({ success: true, seal: data ? toSeal(data) : null });
};
