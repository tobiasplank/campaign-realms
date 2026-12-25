/**
 * Drawn maps (plan 20261224_plan_map_drawing.md, step 2). DM roles only; the
 * heads are ordinary content of kind `map_drawing`.
 *
 * GET                          { drawings: [{ id, mapId }] }
 * GET ?files=1                 { files: [{ id, mapId, files, old }] } how many
 *                              files each finished map has, and how many of
 *                              them are older than a day (leftovers.ts)
 * GET ?drawing=<id>&known=3,1  { pieces: [{ slot, revision, iv, ciphertext }] }
 *                              without those whose revision is the known one
 * GET ?drawing=<id>&piece=0     the same for one piece: 0 holds the title
 * PUT  { drawingId, pieces }   stores all of them or none; 409 when one was
 *                              made from an older revision
 * POST { action: 'link', drawingId, mapId }  names the finished map
 * POST { action: 'copy', drawingId }         keeps the state of a "Done"
 * POST { action: 'tidy', drawingId, mapId, revision, keep, replaced }
 *                              deletes the files of a replaced picture; 409
 *                              when the map stands at another revision
 *
 * The database checks the role again and takes the campaign from the stored
 * drawing; here it must be the one of the address.
 */
import type { APIRoute } from 'astro';
import { allPages, idChunks } from '../../../../lib/api/paging';
import { contentError, contentRequest, contentWriteError, type ContentRequest } from '../../../../lib/campaignContent/server';
import { MAP_BUCKET } from '../../../../lib/assets';
import { byteaToBase64 } from '../../../../lib/characters/wire';
import { json, readJsonBody, readJsonObject, SMALL_BODY_BYTES } from '../../../../lib/http';
import { parseDrawingAction, parseKnown, parseSealedPieces, PIECES_BODY_BYTES } from '../../../../lib/maps/drawing/wire';
import { refuseClosedDrawing } from '../../../../lib/maps/drawing/open';
import { refuseOthers } from '../../../../lib/maps/server';
import { isUuid } from '../../../../lib/validate';

/** The answer when this is no drawing of the campaign, or null */
async function notHere({ supabase, locale, campaignId }: ContentRequest, drawingId: string, mapId: string | null = null): Promise<Response | null> {
  const { data, error } = await supabase.from('campaign_map_drawings').select('id, map_id').eq('campaign_id', campaignId).eq('id', drawingId).maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  return data && (mapId === null || data.map_id === mapId) ? null : contentError('notFound', 404, locale);
}

/** An archived or suspended campaign is no conflict: trying again changes nothing, so an open drawing stops (saving.ts) */
const refused = (error: Parameters<typeof contentWriteError>[0], locale: ContentRequest['locale']): Response =>
  error.details === 'campaign_inactive' ? contentError('campaignInactive', 403, locale) : contentWriteError(error, locale);

const DAY_MS = 24 * 60 * 60 * 1000;

async function drawnFiles({ supabase, locale, campaignId }: ContentRequest): Promise<Response> {
  const drawings = await allPages('map-drawings', (from, to) => supabase.from('campaign_map_drawings').select('id, map_id').eq('campaign_id', campaignId).not('map_id', 'is', null).order('id').range(from, to));
  if (!drawings) return contentError('loadFailed', 500, locale);
  const found = new Map<string, { id: string; mapId: string; files: number; old: number }>(drawings.flatMap((row) => (row.map_id === null ? [] : [[row.map_id, { id: row.id, mapId: row.map_id, files: 0, old: 0 }]])));
  const yesterday = Date.now() - DAY_MS;
  for (const chunk of idChunks([...found.keys()])) {
    const rows = await allPages('map-drawings', (from, to) =>
      supabase.from('media_objects').select('content_id, created_at').eq('bucket_id', MAP_BUCKET).eq('subject_type', 'campaign').eq('subject_id', campaignId).in('content_id', chunk).order('id').range(from, to),
    );
    if (!rows) return contentError('loadFailed', 500, locale);
    for (const row of rows) {
      const map = found.get(row.content_id ?? '');
      if (!map) continue;
      map.files += 1;
      if (Date.parse(row.created_at) < yesterday) map.old += 1;
    }
  }
  return json({ success: true, files: [...found.values()] });
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const drawingId = context.url.searchParams.get('drawing');
  const known = parseKnown(context.url.searchParams.get('known'));
  const only = context.url.searchParams.get('piece');
  if ((drawingId !== null && !isUuid(drawingId)) || !known || (only !== null && only !== '0')) return contentError('invalidRequest', 400, locale);
  const refusal = (await refuseOthers(request)) ?? (await refuseClosedDrawing(request));
  if (refusal) return refusal;

  if (context.url.searchParams.get('files') === '1') return drawnFiles(request);
  if (drawingId === null) {
    const rows = await allPages('map-drawings', (from, to) => supabase.from('campaign_map_drawings').select('id, map_id').eq('campaign_id', campaignId).order('id').range(from, to));
    return rows ? json({ success: true, drawings: rows.map((row) => ({ id: row.id, mapId: row.map_id })) }) : contentError('loadFailed', 500, locale);
  }

  const missing = await notHere(request, drawingId);
  if (missing) return missing;
  const pieces = () => supabase.from('campaign_map_pieces');
  const all = pieces().select('slot, revision').eq('campaign_id', campaignId).eq('drawing_id', drawingId);
  const list = await (only === null ? all : all.eq('slot', 0));
  if (list.error) return contentError('loadFailed', 500, locale);
  const slots = list.data.filter((row) => known[row.slot] !== row.revision).map((row) => row.slot);
  if (slots.length === 0) return json({ success: true, pieces: [] });
  const rows = await pieces().select('slot, revision, iv, ciphertext').eq('campaign_id', campaignId).eq('drawing_id', drawingId).in('slot', slots).order('slot');
  if (rows.error) return contentError('loadFailed', 500, locale);
  return json({ success: true, pieces: rows.data.map((row) => ({ slot: row.slot, revision: row.revision, iv: byteaToBase64(row.iv), ciphertext: byteaToBase64(row.ciphertext) })) });
};

export const PUT: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  // Before the large body is read
  const refusal = (await refuseOthers(request)) ?? (await refuseClosedDrawing(request));
  if (refusal) return refusal;
  const body = await readJsonObject(context.request, ['drawingId', 'pieces'], PIECES_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const pieces = parseSealedPieces(body.value.pieces);
  if (!isUuid(body.value.drawingId) || !pieces) return contentError('invalidRequest', 400, locale);
  const missing = await notHere(request, body.value.drawingId);
  if (missing) return missing;
  const { error } = await supabase.rpc('save_map_pieces', { p_drawing_id: body.value.drawingId, p_pieces: pieces.map(({ slot, revision, iv, ciphertext }) => ({ slot, revision, iv, ciphertext })) });
  return error ? refused(error, locale) : json({ success: true });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  const body = await readJsonBody(context.request, 2 * SMALL_BODY_BYTES);
  const action = body.ok ? parseDrawingAction(body.value) : null;
  if (!action) return contentError('invalidRequest', 400, locale);
  const missing = (await refuseOthers(request)) ?? (await refuseClosedDrawing(request)) ?? (await notHere(request, action.drawingId, action.action === 'tidy' ? action.mapId : null));
  if (missing) return missing;
  // Two drawings that name the same map answer 23505, which is a conflict like any other
  const { error } =
    action.action === 'link'
      ? await supabase.rpc('link_map_drawing', { p_drawing_id: action.drawingId, p_map_id: action.mapId })
      : action.action === 'copy'
        ? await supabase.rpc('keep_map_copy', { p_drawing_id: action.drawingId })
        : await supabase.rpc('tidy_map_files', { p_map_id: action.mapId, p_revision: action.revision, p_keep: action.keep, p_replaced: action.replaced });
  return error ? refused(error, locale) : json({ success: true });
};
