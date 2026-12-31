/** Drawing a map together (plan 20261227_plan_map_drawing_together.md), DM roles only: the relay of src/lib/realtime/liveRoute.ts. */
import { contentError } from '../../../../lib/campaignContent/server';
import { liveRoute } from '../../../../lib/realtime/liveRoute';

export const { GET, POST } = liveRoute({
  topic: 'map-drawing',
  missingIn: async ({ supabase, locale, campaignId }, id) => {
    const { data, error } = await supabase.from('campaign_map_drawings').select('id').eq('campaign_id', campaignId).eq('id', id).maybeSingle();
    if (error) return contentError('loadFailed', 500, locale);
    return data ? null : contentError('notFound', 404, locale);
  },
});
