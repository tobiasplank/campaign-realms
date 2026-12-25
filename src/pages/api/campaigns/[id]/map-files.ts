/**
 * Stored picture files of the campaign's maps (plan
 * 20261221_plan_next_stage/09_maps_core.md, phase 2). DM roles only.
 *
 * GET     { used, limit }
 * DELETE  { paths } takes back files of the caller's own upload that was
 *         broken off and gives their room back. Paths that are no map file of
 *         the campaign, come from somebody else or belong to a saved map are
 *         ignored: those go with their map. The head of a view is saved
 *         before its first pictures, so there the files in force are kept
 *         (campaign_map_fogs.files) and only the others go. Only the browser
 *         that uploads saves the map or the view, and it asks for this only
 *         when it does not (any more) or was refused for certain, so nothing
 *         is saved between looking and deleting.
 *
 * Uploads go through /api/assets/upload, where each file names its map.
 */
import type { APIRoute } from 'astro';
import { idChunks } from '../../../../lib/api/paging';
import { MAP_BUCKET } from '../../../../lib/assets';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { json, readJsonObject } from '../../../../lib/http';
import { MAP_FILES_PER_REQUEST } from '../../../../lib/maps/client';
import { isMapPath } from '../../../../lib/maps/map';
import { refuseOthers } from '../../../../lib/maps/server';
import { deleteMedia, mediaUnavailableResponse } from '../../../../lib/storage/media';
import { createSupabaseServiceClient } from '../../../../lib/supabase';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const refusal = await refuseOthers(request);
  if (refusal) return refusal;
  const { supabase, locale, campaignId } = request;
  const [usage, limits] = await Promise.all([
    supabase.from('campaign_map_usage').select('bytes').eq('campaign_id', campaignId).maybeSingle(),
    supabase.from('plan_limits').select('campaign_map_bytes').eq('plan', 'free').maybeSingle(),
  ]);
  if (usage.error || !limits.data) return contentError('loadFailed', 500, locale);
  return json({ success: true, used: usage.data?.bytes ?? 0, limit: limits.data.campaign_map_bytes });
};

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  const body = await readJsonObject(context.request, ['paths'], 16 * 1024);
  if (!body.ok) return contentError('invalidRequest', body.status, locale);
  const { paths } = body.value;
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > MAP_FILES_PER_REQUEST || !paths.every(isMapPath)) return contentError('invalidRequest', 400, locale);
  const refusal = await refuseOthers(request);
  if (refusal) return refusal;
  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  // Only what the bookkeeping names as a map file of this campaign
  const found: { path: string; mapId: string | null }[] = [];
  for (const chunk of idChunks(paths.filter((path) => path.startsWith(`${userId}/`)))) {
    const { data, error } = await supabase
      .from('media_objects')
      .select('object_path, content_id')
      .eq('bucket_id', MAP_BUCKET)
      .eq('subject_type', 'campaign')
      .eq('subject_id', campaignId)
      .in('object_path', chunk);
    if (error) return contentError('loadFailed', 500, locale);
    found.push(...data.map((row) => ({ path: row.object_path, mapId: row.content_id })));
  }
  const saved = new Set<string>();
  const views: string[] = [];
  for (const chunk of idChunks([...new Set(found.flatMap(({ mapId }) => mapId ?? []))])) {
    const { data, error } = await supabase.from('campaign_content').select('id, kind').eq('campaign_id', campaignId).in('id', chunk);
    if (error) return contentError('loadFailed', 500, locale);
    for (const row of data) {
      if (row.kind === 'map_view') views.push(row.id);
      else saved.add(row.id);
    }
  }
  const inForce = new Set<string>();
  for (const chunk of idChunks(views)) {
    const { data, error } = await supabase.from('campaign_map_fogs').select('files').eq('campaign_id', campaignId).in('view_id', chunk);
    if (error) return contentError('loadFailed', 500, locale);
    for (const path of data.flatMap((row) => row.files)) inForce.add(path);
  }
  const own = found.filter(({ path, mapId }) => !inForce.has(path) && (mapId === null || !saved.has(mapId))).map(({ path }) => path);
  return (await deleteMedia(service, MAP_BUCKET, own)) ? json({ success: true }) : contentError('filesStayed', 500, locale);
};
