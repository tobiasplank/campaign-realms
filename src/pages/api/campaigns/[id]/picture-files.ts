/**
 * What the campaign's pictures take of their room (plan
 * 20261229_plan_picture_albums.md). DM roles only.
 *
 * GET  { used, limit, files: { path: bytes } }
 *
 * The server can't tell which file belongs to which entry, only the browser
 * can: it adds up the files of the pictures it has opened. Maps have a room of
 * their own (map-files.ts).
 */
import type { APIRoute } from 'astro';
import { allPages } from '../../../../lib/api/paging';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { json } from '../../../../lib/http';
import { refuseOthers } from '../../../../lib/maps/server';
import { BUCKET } from '../../../../lib/wiki/images';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const refusal = await refuseOthers(request);
  if (refusal) return refusal;
  const { supabase, locale, campaignId } = request;
  const [usage, limits, files] = await Promise.all([
    supabase.from('storage_usage').select('media_bytes').eq('subject_type', 'campaign').eq('subject_id', campaignId).maybeSingle(),
    supabase.from('plan_limits').select('campaign_media_bytes').eq('plan', 'free').maybeSingle(),
    allPages('presentation', (from, to) =>
      supabase.from('media_objects').select('object_path, byte_size').eq('bucket_id', BUCKET).eq('subject_type', 'campaign').eq('subject_id', campaignId).order('id').range(from, to),
    ),
  ]);
  if (usage.error || !limits.data || !files) return contentError('loadFailed', 500, locale);
  return json({ success: true, used: usage.data?.media_bytes ?? 0, limit: limits.data.campaign_media_bytes, files: Object.fromEntries(files.map(({ object_path, byte_size }) => [object_path, byte_size])) });
};
