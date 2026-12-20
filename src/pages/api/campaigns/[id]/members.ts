/**
 * PATCH /api/campaigns/<id>/members: changes a member's role (plan
 * documentation/20261219_plan_ui_feedback_round.md, 2.2).
 * Body: `{ userId, role }` with role co_owner | dm | player | guest.
 *
 * Runs as the caller: RLS lets only the owner and co-owners update roles and
 * the database keeps the owner role to ownership transfers. The finer rules
 * (only the owner names co-owners, co-owners don't change each other or
 * themselves) are checked here with assignableRoles. Triggers on
 * campaign_members take back or hand on the DM key and write the log entry.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { json, readJsonObject } from '../../../../lib/http';
import { UUID } from '../../../../lib/characters/server';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { assignableRoles, isAssignableRole } from '../../../../lib/campaign/memberRoles';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { resolveLocale, translate, type Locale } from '../../../../i18n';

const failure = (key: string, status: number, locale: Locale) => json({ success: false, error: translate(locale, `players.members.errors.${key}`) }, status);

export const PATCH: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return failure('forbidden', 401, locale);

  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return failure('invalid', 400, locale);

  const body = await readJsonObject(context.request, ['userId', 'role'], 1_000);
  const { userId, role } = body.ok ? body.value : {};
  if (typeof userId !== 'string' || !UUID.test(userId) || !isAssignableRole(role)) return failure('invalid', 400, locale);

  const { data: rows, error: readError } = await supabase
    .from('campaign_members')
    .select('user_id, role')
    .eq('campaign_id', campaignId)
    .in('user_id', [user.id, userId]);
  if (readError) {
    console.error('[campaigns] Reading members for a role change failed:', readError.code);
    return failure('failed', 500, locale);
  }
  const actorRole = toCampaignRole(rows?.find((row) => row.user_id === user.id)?.role);
  const targetRole = toCampaignRole(rows?.find((row) => row.user_id === userId)?.role);
  if (!actorRole) return failure('forbidden', 403, locale);
  if (!targetRole) return failure('notMember', 404, locale);
  if (!assignableRoles({ id: user.id, role: actorRole }, { id: userId, role: targetRole }).includes(role)) return failure('forbidden', 403, locale);
  if (targetRole === role) return json({ success: true, role });

  const { data: updated, error } = await supabase
    .from('campaign_members')
    .update({ role })
    .eq('campaign_id', campaignId)
    .eq('user_id', userId)
    .select('role');
  if (error) {
    const limit = limitErrorResponse(error, locale);
    if (limit) return limit;
    console.error('[campaigns] Changing a member role failed:', error.code);
    return failure(error.code === '42501' ? 'forbidden' : 'failed', error.code === '42501' ? 403 : 500, locale);
  }
  // RLS hides rows the caller may not update: nothing changed
  if (!updated || updated.length === 0) return failure('forbidden', 403, locale);
  return json({ success: true, role });
};
