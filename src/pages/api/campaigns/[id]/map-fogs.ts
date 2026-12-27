/**
 * Fog on maps as DM roles edit it (plan 20261225_plan_map_fog.md, section 3).
 * The heads of the views are ordinary content of kind `map_view`; what players
 * get of them comes from map-views.ts.
 *
 * GET             { fogs: [{ view, map, group }] } of all maps
 * GET ?map=<id>   { fogs: [{ view, group, revision, iv, ciphertext }] }
 * GET ?maps=<a,b> { fogs: [{ view, map, group, revision, iv, ciphertext }] } of
 *                 up to eight maps
 * PUT  { mapId, groups }  stores one step for all groups named or for none;
 *                 409 when one was made from an older version. The files
 *                 uploaded for it can go back then (map-files.ts).
 * POST { action: 'lift', mapId, content }  ends the fog of all groups and
 *                 stores the map (`content` as for content/[contentId].ts)
 *                 in one step
 *
 * The database checks the role again and takes the campaign from the stored
 * map; here it must be the one of the address.
 */
import type { APIRoute } from 'astro';
import { allPages } from '../../../../lib/api/paging';
import { contentError, contentRequest, contentWriteError, type ContentRequest } from '../../../../lib/campaignContent/server';
import { MAX_CONTENT_BODY_BYTES, toSaveArgs } from '../../../../lib/campaignContent/wire';
import { byteaToBase64 } from '../../../../lib/characters/wire';
import { json, readJsonBody, readJsonObject } from '../../../../lib/http';
import { FOG_BODY_BYTES, parseLiftFog, parseMapIds, parseSealedFogs } from '../../../../lib/maps/fog/wire';
import { refuseOthers } from '../../../../lib/maps/server';
import { startRemoval } from '../../../../lib/storage/removals';
import { isUuid } from '../../../../lib/validate';

/** The answer when this is no map of the campaign, or null */
async function notHere({ supabase, locale, campaignId }: ContentRequest, mapId: string): Promise<Response | null> {
  const { data, error } = await supabase.from('campaign_content').select('id').eq('campaign_id', campaignId).eq('id', mapId).eq('kind', 'map').maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  return data ? null : contentError('notFound', 404, locale);
}

const fogOf = (row: { view_id: string; group_key: string; revision: number; iv: string; ciphertext: string }) => ({ view: row.view_id, group: row.group_key, revision: row.revision, iv: byteaToBase64(row.iv), ciphertext: byteaToBase64(row.ciphertext) });

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const mapId = context.url.searchParams.get('map');
  const several = context.url.searchParams.get('maps');
  const mapIds = several === null ? null : parseMapIds(several);
  if ((mapId !== null && !isUuid(mapId)) || (several !== null && (!mapIds || mapId !== null))) return contentError('invalidRequest', 400, locale);
  const refusal = await refuseOthers(request);
  if (refusal) return refusal;
  if (mapIds) {
    const { data, error } = await supabase.from('campaign_map_fogs').select('view_id, map_id, group_key, revision, iv, ciphertext').eq('campaign_id', campaignId).in('map_id', mapIds).order('view_id');
    if (error) return contentError('loadFailed', 500, locale);
    return json({ success: true, fogs: data.map((row) => ({ map: row.map_id, ...fogOf(row) })) });
  }
  if (mapId === null) {
    const rows = await allPages('map-fogs', (from, to) => supabase.from('campaign_map_fogs').select('view_id, map_id, group_key').eq('campaign_id', campaignId).order('view_id').range(from, to));
    return rows ? json({ success: true, fogs: rows.map((row) => ({ view: row.view_id, map: row.map_id, group: row.group_key })) }) : contentError('loadFailed', 500, locale);
  }
  const { data, error } = await supabase.from('campaign_map_fogs').select('view_id, group_key, revision, iv, ciphertext').eq('campaign_id', campaignId).eq('map_id', mapId).order('view_id');
  if (error) return contentError('loadFailed', 500, locale);
  return json({ success: true, fogs: data.map(fogOf) });
};

export const PUT: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale } = request;
  // Before the large body is read
  const refusal = await refuseOthers(request);
  if (refusal) return refusal;
  const body = await readJsonObject(context.request, ['mapId', 'groups'], FOG_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const { mapId } = body.value;
  const groups = parseSealedFogs(body.value.groups);
  if (!isUuid(mapId) || !groups) return contentError('invalidRequest', 400, locale);
  const missing = await notHere(request, mapId);
  if (missing) return missing;
  const { error } = await supabase.rpc('save_map_fog', { p_map_id: mapId, p_groups: groups.map(({ seen, ...group }) => ({ ...group, seen: seen && { ...seen } })) });
  if (error) return contentWriteError(error, locale);
  // Pictures of areas that were covered again
  if (groups.some(({ seen }) => seen !== null)) startRemoval();
  return json({ success: true });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const refusal = await refuseOthers(request);
  if (refusal) return refusal;
  const body = await readJsonBody(context.request, MAX_CONTENT_BODY_BYTES);
  if (!body.ok) return contentError(body.status === 413 ? 'bodyTooLarge' : 'invalidRequest', body.status, locale);
  const lift = parseLiftFog(body.value);
  if (!lift) return contentError('invalidRequest', 400, locale);
  const missing = await notHere(request, lift.mapId);
  if (missing) return missing;
  const { p_content_id, p_kind: _kind, ...args } = toSaveArgs(campaignId, lift.mapId, lift.content);
  const { data, error } = await supabase.rpc('lift_map_fog', { ...args, p_map_id: p_content_id });
  if (error) return contentWriteError(error, locale);
  startRemoval();
  return json({ success: true, revision: data });
};
