/**
 * Which campaigns may draw maps while the editor is tried out (plan
 * 20261224_plan_map_drawing.md): the server's setting MAP_DRAWING_CAMPAIGNS
 * lists the public ids from the address of a campaign, separated by commas.
 * Without it nobody draws; only development is open then. The server asks it
 * at every request; the deploy passes it on from the GitHub secret of the same
 * name. To open the editor for everyone, remove this file, what imports it and
 * the lines in deploy.yml.
 */
import { isPublicId } from '../../campaign/invites';
import { contentError, type ContentRequest } from '../../campaignContent/server';

/** Whether the setting names the campaign; whole ids only */
export function listsCampaign(setting: string | undefined, publicId: string): boolean {
  return isPublicId(publicId) && (setting ?? '').toLowerCase().split(/[\s,;]+/).includes(publicId.toLowerCase());
}

export function mapDrawingOpen(publicId: string): boolean {
  const setting = process.env.MAP_DRAWING_CAMPAIGNS;
  return setting === undefined && import.meta.env.DEV && import.meta.env.MODE !== 'test' ? true : listsCampaign(setting, publicId);
}

/** The answer while the campaign may not draw, or null */
export async function refuseClosedDrawing({ supabase, locale, campaignId }: ContentRequest): Promise<Response | null> {
  const { data, error } = await supabase.from('campaigns').select('public_id').eq('id', campaignId).maybeSingle();
  if (error) return contentError('loadFailed', 500, locale);
  if (!data) return contentError('notFound', 404, locale);
  return mapDrawingOpen(data.public_id) ? null : contentError('drawingClosed', 403, locale);
}
