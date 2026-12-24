/**
 * Stored picture files of the campaign's maps (plan
 * 20261221_plan_next_stage/09_maps_core.md, phase 2). DM roles only.
 *
 * GET     { used, limit, now, files: [{ path, bytes, storedAt }] }
 * DELETE  { paths } deletes files of this campaign's maps and gives their
 *         room back; paths that are no map file of the campaign are ignored.
 *
 * Uploads go through /api/assets/upload. The server never knows which map a
 * file belongs to: the paths stand in the encrypted payload.
 */
import type { APIRoute } from 'astro';
import { allPages, idChunks } from '../../../../lib/api/paging';
import { MAP_BUCKET } from '../../../../lib/assets';
import { contentError, contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { json, readJsonObject } from '../../../../lib/http';
import { MAP_FILES_PER_REQUEST } from '../../../../lib/maps/client';
import { isMapPath } from '../../../../lib/maps/map';
import { isCampaignDm } from '../../../../lib/rbac';
import { deleteMedia, mediaUnavailableResponse } from '../../../../lib/storage/media';
import { createSupabaseServiceClient } from '../../../../lib/supabase';

/** The answer for everyone who is no DM of the campaign, or null */
async function refused({ supabase, locale, campaignId, userId }: ContentRequest): Promise<Response | null> {
  const { data: member, error } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  if (!member) return contentError('notFound', 404, locale);
  return isCampaignDm(toCampaignRole(member.role)) ? null : contentError('forbidden', 403, locale);
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const refusal = await refused(request);
  if (refusal) return refusal;
  const { supabase, locale, campaignId } = request;
  const [files, usage, limits] = await Promise.all([
    allPages('map-files', (from, to) =>
      supabase
        .from('media_objects')
        .select('object_path, byte_size, created_at')
        .eq('bucket_id', MAP_BUCKET)
        .eq('subject_type', 'campaign')
        .eq('subject_id', campaignId)
        .order('id')
        .range(from, to),
    ),
    supabase.from('campaign_map_usage').select('bytes').eq('campaign_id', campaignId).maybeSingle(),
    supabase.from('plan_limits').select('campaign_map_bytes').eq('plan', 'free').maybeSingle(),
  ]);
  if (!files || usage.error || !limits.data) return contentError('loadFailed', 500, locale);
  return json({
    success: true,
    used: usage.data?.bytes ?? 0,
    limit: limits.data.campaign_map_bytes,
    now: new Date().toISOString(),
    files: files.map((file) => ({ path: file.object_path, bytes: file.byte_size, storedAt: file.created_at })),
  });
};

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonObject(context.request, ['paths'], 16 * 1024);
  if (!body.ok) return contentError('invalidRequest', body.status, locale);
  const { paths } = body.value;
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > MAP_FILES_PER_REQUEST || !paths.every(isMapPath)) return contentError('invalidRequest', 400, locale);
  const refusal = await refused(request);
  if (refusal) return refusal;
  const service = createSupabaseServiceClient();
  if (!service) return mediaUnavailableResponse(locale);

  // Only what the bookkeeping names as a map file of this campaign
  const own: string[] = [];
  for (const chunk of idChunks(paths)) {
    const { data, error } = await supabase
      .from('media_objects')
      .select('object_path')
      .eq('bucket_id', MAP_BUCKET)
      .eq('subject_type', 'campaign')
      .eq('subject_id', campaignId)
      .in('object_path', chunk);
    if (error) return contentError('loadFailed', 500, locale);
    own.push(...data.map((row) => row.object_path));
  }
  return (await deleteMedia(service, MAP_BUCKET, own)) ? json({ success: true }) : contentError('filesStayed', 500, locale);
};
