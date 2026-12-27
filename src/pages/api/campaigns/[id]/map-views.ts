/**
 * What a group sees of maps with fog (plan 20261225_plan_map_fog.md, sections
 * 2 and 3), for every member who may read the head of the view: RLS decides.
 * Nothing here names the map or tells of other groups.
 *
 * GET              { views: [{ id, revision }] } all the caller may read
 * GET ?ids=<a,b>   { views: [{ id, revision, iv, ciphertext }] }; ids that
 *                  don't exist or aren't theirs are missing alike
 */
import type { APIRoute } from 'astro';
import { allPages } from '../../../../lib/api/paging';
import { contentError, contentRequest } from '../../../../lib/campaignContent/server';
import { byteaToBase64 } from '../../../../lib/characters/wire';
import { json } from '../../../../lib/http';
import { parseViewIds } from '../../../../lib/maps/fog/wire';
import { refuseStrangers } from '../../../../lib/maps/server';

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const wanted = context.url.searchParams.get('ids');
  const ids = wanted === null ? null : parseViewIds(wanted);
  if (wanted !== null && !ids) return contentError('invalidRequest', 400, locale);
  const refusal = await refuseStrangers(request);
  if (refusal) return refusal;
  if (!ids) {
    const rows = await allPages('map-views', (from, to) => supabase.from('campaign_map_views').select('id, revision').eq('campaign_id', campaignId).order('id').range(from, to));
    return rows ? json({ success: true, views: rows.map(({ id, revision }) => ({ id, revision })) }) : contentError('loadFailed', 500, locale);
  }
  const { data, error } = await supabase.from('campaign_map_views').select('id, revision, iv, ciphertext').eq('campaign_id', campaignId).in('id', ids).order('id');
  if (error) return contentError('loadFailed', 500, locale);
  return json({ success: true, views: data.map((row) => ({ id: row.id, revision: row.revision, iv: byteaToBase64(row.iv), ciphertext: byteaToBase64(row.ciphertext) })) });
};
