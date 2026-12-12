import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { json } from '../../../../lib/http';
import { t, resolveLocale } from '../../../../i18n';
import { SESSION_EXTEND_STEPS, extendedEnd, validPlannedEnd, type RunningSession } from '../../../../lib/campaign/sessionTimer';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COLUMNS = 'id, started_at, ended_at, planned_end_at';

type SessionRow = { id: string; started_at: string; ended_at: string | null; planned_end_at: string | null };
const toRunning = (row: SessionRow): RunningSession => ({ id: row.id, startedAt: row.started_at, plannedEndAt: row.planned_end_at });

/**
 * Play sessions (plan section 8.8, timer: phase S). Every member reads the
 * running session; owner, co-owner and DM start, plan and end it. Runs with
 * the user's session, so RLS decides who may; the database sets the times,
 * checks the planned end and allows only one running session per campaign.
 *
 * GET  the running session or null
 * POST { action: 'start', plannedEndAt?: ISO }
 *      { action: 'plan', plannedEndAt: ISO | null } or { action: 'plan', extendMinutes: 15 | 30 }
 *      { action: 'end' }
 */
async function preamble(context: Parameters<APIRoute>[0]) {
  const locale = context.locals.locale || resolveLocale(context);
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return json({ success: false, error: t('campaignSessions.notFound', {}, locale) }, 404);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: t('storage.signInRequired', {}, locale) }, 401);
  return { locale, campaignId, supabase } as const;
}

export const GET: APIRoute = async (context) => {
  const request = await preamble(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId } = request;
  const { data } = await supabase.from('campaign_sessions').select(COLUMNS).eq('campaign_id', campaignId).is('ended_at', null).maybeSingle();
  return json({ success: true, session: data ? toRunning(data) : null });
};

export const POST: APIRoute = async (context) => {
  const request = await preamble(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale } = request;
  const body = await context.request.json().catch(() => null);
  const action = body?.action;
  const invalidEnd = () => json({ success: false, error: t('campaignSessions.invalidPlannedEnd', {}, locale) }, 400);

  if (action === 'start') {
    const now = Date.now();
    let plannedEndAt: string | null = null;
    if (body?.plannedEndAt !== undefined && body.plannedEndAt !== null) {
      const end = validPlannedEnd(body.plannedEndAt, now, now);
      if (!end) return invalidEnd();
      plannedEndAt = end.toISOString();
    }
    const { data, error } = await supabase.from('campaign_sessions').insert({ campaign_id: campaignId, planned_end_at: plannedEndAt }).select(COLUMNS).single();
    if (error?.code === '23505') return json({ success: false, error: t('campaignSessions.alreadyRunning', {}, locale) }, 409);
    if (error?.code === '23514') return invalidEnd();
    if (error || !data) return json({ success: false, error: t('campaignSessions.forbidden', {}, locale) }, 403);
    return json({ success: true, session: toRunning(data) });
  }

  if (action === 'plan') {
    const { data: running } = await supabase.from('campaign_sessions').select(COLUMNS).eq('campaign_id', campaignId).is('ended_at', null).maybeSingle();
    if (!running) return json({ success: false, error: t('campaignSessions.noneRunning', {}, locale) }, 409);
    const now = Date.now();
    let plannedEndAt: string | null;
    if ((SESSION_EXTEND_STEPS as readonly unknown[]).includes(body?.extendMinutes)) {
      plannedEndAt = extendedEnd(running.planned_end_at, body.extendMinutes as number, now).toISOString();
    } else if (body?.plannedEndAt === null) {
      plannedEndAt = null;
    } else {
      const end = validPlannedEnd(body?.plannedEndAt, Date.parse(running.started_at), now);
      if (!end) return invalidEnd();
      plannedEndAt = end.toISOString();
    }
    const { data, error } = await supabase
      .from('campaign_sessions')
      .update({ planned_end_at: plannedEndAt })
      .eq('id', running.id)
      .is('ended_at', null)
      .select(COLUMNS);
    if (error?.code === '23514') return invalidEnd();
    if (error) return json({ success: false, error: t('campaignSessions.forbidden', {}, locale) }, 403);
    if (!data?.length) return json({ success: false, error: t('campaignSessions.forbidden', {}, locale) }, 403);
    return json({ success: true, session: toRunning(data[0]) });
  }

  if (action === 'end') {
    const { data, error } = await supabase
      .from('campaign_sessions')
      .update({ ended_at: new Date().toISOString() })
      .eq('campaign_id', campaignId)
      .is('ended_at', null)
      .select(COLUMNS);
    if (error) return json({ success: false, error: t('campaignSessions.forbidden', {}, locale) }, 403);
    if (!data?.length) return json({ success: false, error: t('campaignSessions.noneRunning', {}, locale) }, 409);
    return json({ success: true, session: data[0] });
  }

  return json({ success: false, error: t('campaignSessions.invalidAction', {}, locale) }, 400);
};
