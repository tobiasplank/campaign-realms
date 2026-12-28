/**
 * GET/POST /api/campaigns/<id>/sessions: the running game session and its
 * planning folder; DM roles start, extend and end sessions and add past ones.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { json, readJsonOrNull } from '../../../../lib/http';
import { resolveLocale, translate, type Locale } from '../../../../i18n';
import { SESSION_EXTEND_STEPS, extendedEnd, isPastSession, validPlannedEnd, type RunningSession } from '../../../../lib/campaign/sessionTimer';
import { dbErrorResponse, logApiError, type DbError } from '../../../../lib/api/errors';
import { hasOnly, isObject, isUuid } from '../../../../lib/validate';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';

/** Missing rights keep the session wording; limits, conflicts and other database errors are mapped */
function sessionError(error: DbError, locale: Locale): Response {
  if (error.code !== '42501') return dbErrorResponse(error, locale, 'sessions');
  logApiError('sessions', 'Refused by the database', error);
  return json({ success: false, error: translate(locale, 'campaignSessions.forbidden') }, 403);
}

const COLUMNS = 'id, started_at, ended_at, planned_end_at, plan_folder_id';

type SessionRow = { id: string; started_at: string; ended_at: string | null; planned_end_at: string | null; plan_folder_id: string | null };
/** The planning folder is DM material (audit F-A9a-7): other members get null */
const toRunning = (row: SessionRow, isDm: boolean): RunningSession => ({
  id: row.id,
  startedAt: row.started_at,
  plannedEndAt: row.planned_end_at,
  planFolderId: isDm ? row.plan_folder_id : null,
});
/** A planning folder id from the body: undefined when absent, false when invalid */
const folderOf = (value: unknown): string | null | undefined | false => (value === undefined ? undefined : value === null ? null : typeof value === 'string' && isUuid(value) ? value : false);

/**
 * Play sessions (plan section 8.8, timer: phase S). Every member reads the
 * running session; DMs start, plan and end it. Runs with
 * the user's session, so RLS decides who may; the database sets the times,
 * checks the planned end and allows only one running session per campaign.
 *
 * GET  the running session or null; with ?folders=1 also the sessions
 *      played from a planning folder (phase P)
 * POST { action: 'start', plannedEndAt?: ISO, planFolderId?: uuid }
 *      { action: 'folder', planFolderId: uuid | null } (running session)
 *      { action: 'plan', plannedEndAt: ISO | null } or { action: 'plan', extendMinutes: 15 | 30 }
 *      { action: 'end' } also pauses the running fight (trigger, plan 20261221/02, phase 4)
 *      { action: 'backfill', startedAt: ISO, endedAt: ISO } adds a session
 *      played in the past (RPC backfill_campaign_session, plan
 *      20261222_plan_assistant_gaps.md); equal times: only the day is known
 * DELETE ?session=<uuid> removes an ended session (DM roles; RLS decides)
 */
async function preamble(context: Parameters<APIRoute>[0]) {
  const locale = context.locals.locale || resolveLocale(context);
  const campaignId = context.params.id ?? '';
  if (!isUuid(campaignId)) return json({ success: false, error: translate(locale, 'campaignSessions.notFound') }, 404);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'storage.signInRequired') }, 401);
  const { data: member, error: memberError } = await supabase
    .from('campaign_members')
    .select('role')
    .eq('campaign_id', campaignId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (memberError) return sessionError(memberError, locale);
  const isDm = isCampaignDm(toCampaignRole(member?.role));
  return { locale, campaignId, supabase, isDm } as const;
}

export const GET: APIRoute = async (context) => {
  const request = await preamble(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale, isDm } = request;
  const { data, error } = await supabase.from('campaign_sessions').select(COLUMNS).eq('campaign_id', campaignId).is('ended_at', null).maybeSingle();
  if (error) return sessionError(error, locale);
  if (context.url.searchParams.get('folders') !== '1' || !isDm) return json({ success: true, session: data ? toRunning(data, isDm) : null });
  const { data: linked, error: linkedError } = await supabase
    .from('campaign_sessions')
    .select(COLUMNS)
    .eq('campaign_id', campaignId)
    .not('plan_folder_id', 'is', null)
    .order('started_at', { ascending: false })
    .limit(500);
  if (linkedError) return sessionError(linkedError, locale);
  return json({
    success: true,
    session: data ? toRunning(data, isDm) : null,
    linked: (linked ?? []).map((row) => ({ id: row.id, startedAt: row.started_at, endedAt: row.ended_at, planFolderId: row.plan_folder_id })),
  });
};

export const POST: APIRoute = async (context) => {
  const request = await preamble(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale, isDm } = request;
  const raw = await readJsonOrNull(context.request);
  if (!isObject(raw) || !hasOnly(raw, ['action', 'plannedEndAt', 'extendMinutes', 'planFolderId', 'startedAt', 'endedAt'])) {
    return json({ success: false, error: translate(locale, 'campaignSessions.invalidAction') }, 400);
  }
  const body = raw;
  const action = body.action;
  const invalidEnd = () => json({ success: false, error: translate(locale, 'campaignSessions.invalidPlannedEnd') }, 400);

  if (action === 'start') {
    const now = Date.now();
    let plannedEndAt: string | null = null;
    if (body.plannedEndAt !== undefined && body.plannedEndAt !== null) {
      const end = validPlannedEnd(body.plannedEndAt, now, now);
      if (!end) return invalidEnd();
      plannedEndAt = end.toISOString();
    }
    const planFolderId = folderOf(body.planFolderId);
    if (planFolderId === false) return json({ success: false, error: translate(locale, 'campaignSessions.invalidAction') }, 400);
    const { data, error } = await supabase
      .from('campaign_sessions')
      .insert({ campaign_id: campaignId, planned_end_at: plannedEndAt, plan_folder_id: planFolderId ?? null })
      .select(COLUMNS)
      .single();
    if (error?.code === '23505') return json({ success: false, error: translate(locale, 'campaignSessions.alreadyRunning') }, 409);
    if (error?.code === '23514') return invalidEnd();
    if (error) return sessionError(error, locale);
    if (!data) return json({ success: false, error: translate(locale, 'campaignSessions.forbidden') }, 403);
    return json({ success: true, session: toRunning(data, isDm) });
  }

  if (action === 'backfill') {
    const { startedAt, endedAt } = body;
    const invalidTimes = () => json({ success: false, error: translate(locale, 'campaignSessions.invalidPastTimes') }, 400);
    if (!hasOnly(body, ['action', 'startedAt', 'endedAt'])) return json({ success: false, error: translate(locale, 'campaignSessions.invalidAction') }, 400);
    if (!isPastSession(startedAt, endedAt, Date.now())) return invalidTimes();
    const { data, error } = await supabase.rpc('backfill_campaign_session', { p_campaign_id: campaignId, p_started_at: startedAt as string, p_ended_at: endedAt as string });
    if (error?.details === 'session_overlap') return json({ success: false, error: translate(locale, 'campaignSessions.overlapsSession') }, 409);
    if (error?.details === 'session_limit') return json({ success: false, error: translate(locale, 'campaignSessions.tooManyPast') }, 409);
    if (error?.code === '23514') return invalidTimes();
    if (error) return sessionError(error, locale);
    return json({ success: true, sessionId: data });
  }

  if (action === 'plan') {
    const { data: running, error: runningError } = await supabase.from('campaign_sessions').select(COLUMNS).eq('campaign_id', campaignId).is('ended_at', null).maybeSingle();
    if (runningError) return sessionError(runningError, locale);
    if (!running) return json({ success: false, error: translate(locale, 'campaignSessions.noneRunning') }, 409);
    const now = Date.now();
    let plannedEndAt: string | null;
    const extendMinutes = body.extendMinutes;
    if (typeof extendMinutes === 'number' && (SESSION_EXTEND_STEPS as readonly number[]).includes(extendMinutes)) {
      plannedEndAt = extendedEnd(running.planned_end_at, extendMinutes, now).toISOString();
    } else if (body.plannedEndAt === null) {
      plannedEndAt = null;
    } else {
      const end = validPlannedEnd(body.plannedEndAt, Date.parse(running.started_at), now);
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
    if (error) return sessionError(error, locale);
    if (!data?.length) return json({ success: false, error: translate(locale, 'campaignSessions.forbidden') }, 403);
    return json({ success: true, session: toRunning(data[0], isDm) });
  }

  if (action === 'folder') {
    const planFolderId = folderOf(body.planFolderId);
    if (planFolderId === false || planFolderId === undefined) return json({ success: false, error: translate(locale, 'campaignSessions.invalidAction') }, 400);
    const { data, error } = await supabase
      .from('campaign_sessions')
      .update({ plan_folder_id: planFolderId })
      .eq('campaign_id', campaignId)
      .is('ended_at', null)
      .select(COLUMNS);
    if (error?.code === '23514') return json({ success: false, error: translate(locale, 'campaignSessions.invalidAction') }, 400);
    if (error) return sessionError(error, locale);
    if (!data?.length) return json({ success: false, error: translate(locale, 'campaignSessions.noneRunning') }, 409);
    return json({ success: true, session: toRunning(data[0], isDm) });
  }

  if (action === 'end') {
    const { data, error } = await supabase
      .from('campaign_sessions')
      .update({ ended_at: new Date().toISOString() })
      .eq('campaign_id', campaignId)
      .is('ended_at', null)
      .select(COLUMNS);
    // The database pauses the running fight with the session; with ten paused ones it can't
    if (error?.details === 'encounter_paused_limit') return json({ success: false, error: translate(locale, 'campaignContent.errors.encounterPausedLimit') }, 409);
    if (error) return sessionError(error, locale);
    if (!data?.length) return json({ success: false, error: translate(locale, 'campaignSessions.noneRunning') }, 409);
    return json({ success: true, session: toRunning(data[0], isDm) });
  }

  return json({ success: false, error: translate(locale, 'campaignSessions.invalidAction') }, 400);
};

export const DELETE: APIRoute = async (context) => {
  const request = await preamble(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale, isDm } = request;
  const sessionId = context.url.searchParams.get('session') ?? '';
  if (!isUuid(sessionId)) return json({ success: false, error: translate(locale, 'campaignSessions.invalidAction') }, 400);
  if (!isDm) return json({ success: false, error: translate(locale, 'campaignSessions.forbidden') }, 403);
  const { data, error } = await supabase.from('campaign_sessions').delete().eq('campaign_id', campaignId).eq('id', sessionId).not('ended_at', 'is', null).select('id');
  if (error) return sessionError(error, locale);
  if (!data?.length) return json({ success: false, error: translate(locale, 'campaignSessions.notDeletable') }, 409);
  return json({ success: true });
};
