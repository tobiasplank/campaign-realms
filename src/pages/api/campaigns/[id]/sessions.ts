import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { json } from '../../../../lib/http';
import { t, resolveLocale } from '../../../../i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Play sessions (plan section 8.8): owner, co-owner and DM start and end
 * them. Runs with the user's session, so RLS decides who may; the database
 * sets the times and allows only one running session per campaign.
 *
 * POST { action: 'start' | 'end' }
 */
export const POST: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return json({ success: false, error: t('campaignSessions.notFound', {}, locale) }, 404);

  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: t('storage.signInRequired', {}, locale) }, 401);

  const body = await context.request.json().catch(() => null);
  const action = body?.action;

  if (action === 'start') {
    const { data, error } = await supabase
      .from('campaign_sessions')
      .insert({ campaign_id: campaignId })
      .select('id, started_at')
      .single();
    if (error?.code === '23505') return json({ success: false, error: t('campaignSessions.alreadyRunning', {}, locale) }, 409);
    if (error || !data) return json({ success: false, error: t('campaignSessions.forbidden', {}, locale) }, 403);
    return json({ success: true, session: data });
  }

  if (action === 'end') {
    const { data, error } = await supabase
      .from('campaign_sessions')
      .update({ ended_at: new Date().toISOString() })
      .eq('campaign_id', campaignId)
      .is('ended_at', null)
      .select('id, started_at, ended_at');
    if (error) return json({ success: false, error: t('campaignSessions.forbidden', {}, locale) }, 403);
    if (!data?.length) return json({ success: false, error: t('campaignSessions.noneRunning', {}, locale) }, 409);
    return json({ success: true, session: data[0] });
  }

  return json({ success: false, error: t('campaignSessions.invalidAction', {}, locale) }, 400);
};
