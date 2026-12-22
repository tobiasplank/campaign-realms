/**
 * GET/POST /api/campaigns/<id>/invites: lists and creates expiring, optionally
 * use-limited invites ([DB-6]).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../../../lib/supabase';
import { json, readJsonOrNull } from '../../../../../lib/http';
import { hasOnly, isObject, isOneOf, isUuid } from '../../../../../lib/validate';
import { DEFAULT_INVITE_EXPIRY_DAYS, INVITE_EXPIRY_DAYS, INVITE_MAX_USES, INVITE_ROLES } from '../../../../../lib/campaign/invites';
import { limitErrorResponse } from '../../../../../lib/storage/media';

/*
 * Invites of one campaign. Runs with the user's session, so RLS on
 * campaign_invites decides access: only DMs can list or
 * create them.
 */

const INVITE_COLUMNS = 'id, code, role, expires_at, max_uses, use_count, revoked_at, created_at';

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const campaignId = context.params.id;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: 'unauthenticated' }, 401);
  if (!isUuid(campaignId)) return json({ success: false, error: 'missing_campaign' }, 400);

  // Active invites only: revoked, expired and used-up ones are hidden.
  const { data, error } = await supabase
    .from('campaign_invites')
    .select(INVITE_COLUMNS)
    .eq('campaign_id', campaignId)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  if (error) return json({ success: false, error: 'load_failed' }, 500);
  const invites = (data ?? []).filter((invite) => invite.max_uses === null || invite.use_count < invite.max_uses);
  return json({ success: true, invites });
};

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const campaignId = context.params.id;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: 'unauthenticated' }, 401);
  if (!isUuid(campaignId)) return json({ success: false, error: 'missing_campaign' }, 400);

  const body = await readJsonOrNull(context.request);
  if (!isObject(body) || !hasOnly(body, ['role', 'expiresInDays', 'maxUses'])) return json({ success: false, error: 'invalid_body' }, 400);

  const role: unknown = body.role ?? 'player';
  const expiresInDays: unknown = body.expiresInDays ?? DEFAULT_INVITE_EXPIRY_DAYS;
  const maxUses: unknown = body.maxUses ?? null;

  if (
    !isOneOf(INVITE_ROLES, role) ||
    typeof expiresInDays !== 'number' ||
    !(INVITE_EXPIRY_DAYS as readonly number[]).includes(expiresInDays) ||
    !(maxUses === null || typeof maxUses === 'number') ||
    !(INVITE_MAX_USES as readonly (number | null)[]).includes(maxUses)
  ) {
    return json({ success: false, error: 'invalid_options' }, 400);
  }

  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from('campaign_invites')
    .insert({ campaign_id: campaignId, role, created_by: user.id, expires_at: expiresAt, max_uses: maxUses })
    .select(INVITE_COLUMNS)
    .single();

  const limit = limitErrorResponse(error, context.locals.locale);
  if (limit) return limit;
  if (error || !data) {
    // 42501: RLS rejected the insert (not a DM, or a DM invite by someone who isn't the owner).
    return json({ success: false, error: error?.code === '42501' ? 'forbidden' : 'create_failed' }, error?.code === '42501' ? 403 : 500);
  }
  return json({ success: true, invite: data }, 201);
};
