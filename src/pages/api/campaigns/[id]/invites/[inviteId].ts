/**
 * DELETE /api/campaigns/<id>/invites/<inviteId>: revokes an invite ([DB-6]).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../../../lib/supabase';
import { json } from '../../../../../lib/http';
import { isUuid } from '../../../../../lib/validate';

/* Revokes an invite. RLS limits this to owners and co-owners of the campaign. */
export const DELETE: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const { id: campaignId, inviteId } = context.params;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: 'unauthenticated' }, 401);
  if (!isUuid(campaignId) || !isUuid(inviteId)) return json({ success: false, error: 'missing_invite' }, 400);

  const { data, error } = await supabase
    .from('campaign_invites')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', inviteId)
    .eq('campaign_id', campaignId)
    .is('revoked_at', null)
    .select('id');

  if (error) return json({ success: false, error: 'revoke_failed' }, 500);
  if (!data || data.length === 0) return json({ success: false, error: 'not_found' }, 404);
  return json({ success: true });
};
