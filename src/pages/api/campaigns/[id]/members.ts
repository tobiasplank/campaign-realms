/**
 * /api/campaigns/<id>/members: roles and memberships (plan
 * documentation/20261221_plan_next_stage/03_roles.md).
 *
 * GET    `?keysOf=<userId>` which current keys only this member holds, for the
 *        question before a DM changes, removes or leaves (DM roles)
 * PATCH  `{ userId, role }` gives a member the role dm, player or guest
 * DELETE `{ userId }`       removes a member; with the own id: leaves
 *
 * Runs as the caller: the database lets DMs change and remove players and
 * guests and only the owner appoint and remove DMs. The same rules are
 * checked here first (memberRoles.ts), so the answer says what is wrong.
 * Triggers on campaign_members take back or hand on keys and write the log.
 */
import type { APIContext, APIRoute } from 'astro';
import { json, readJsonObject } from '../../../../lib/http';
import { isUuid } from '../../../../lib/validate';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { againAfterDeadlock, apiError, dbErrorResponse, logApiError, type DbError } from '../../../../lib/api/errors';
import { contentRequest, type ContentRequest } from '../../../../lib/campaignContent/server';
import { campaignRoleOf } from '../../../../lib/campaign/roles';
import { assignableRoles, isAssignableRole, mayRemoveMember } from '../../../../lib/campaign/memberRoles';
import type { Locale } from '../../../../i18n';
import { toCampaignKeyKind, type CampaignRole } from '../../../../types/database.types';

const failure = (key: string, status: number, locale: Locale) => apiError(locale, `players.members.errors.${key}`, status);

function writeError(error: DbError, locale: Locale): Response {
  if (error.details === 'owner_must_pass') return failure('ownerMustPass', 409, locale);
  if (error.details === 'last_key_holder') return apiError(locale, 'onlyKey.mine', 409);
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  if (error.code === '42501') {
    logApiError('members', 'Refused by the database', error);
    return failure('forbidden', 403, locale);
  }
  return dbErrorResponse(error, locale, 'members', 'players.members.errors.failed');
}

interface Pair {
  actor: { id: string; role: CampaignRole };
  target: { id: string; role: CampaignRole };
}

/** Both members with their roles, or the response to send instead */
async function loadPair({ supabase, campaignId, userId, locale }: ContentRequest, targetId: string): Promise<Pair | Response> {
  const [campaign, rows] = await Promise.all([
    supabase.from('campaigns').select('owner_id').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId).in('user_id', [userId, targetId]),
  ]);
  const error = campaign.error ?? rows.error;
  if (error) {
    logApiError('members', 'Reading members failed', error);
    return failure('failed', 500, locale);
  }
  const roleOf = (id: string) => {
    const row = rows.data?.find((member) => member.user_id === id);
    return campaign.data && row ? campaignRoleOf(campaign.data.owner_id, id, row.role) : null;
  };
  const actor = roleOf(userId);
  const target = roleOf(targetId);
  if (!actor) return failure('forbidden', 403, locale);
  if (!target) return failure('notMember', 404, locale);
  return { actor: { id: userId, role: actor }, target: { id: targetId, role: target } };
}

/** The signed-in member and the body's `userId`, or the response to send instead */
async function preamble(context: APIContext, keys: readonly string[]) {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const body = await readJsonObject(context.request, keys, 1_000);
  if (!body.ok || !isUuid(body.value.userId)) return failure('invalid', 400, request.locale);
  return { request, targetId: body.value.userId, role: body.value.role };
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, campaignId, locale } = request;
  const target = context.url.searchParams.get('keysOf');
  if (!isUuid(target)) return failure('invalid', 400, locale);
  const { data, error } = await supabase.rpc('campaign_keys_only_with', { p_campaign_id: campaignId, p_user_id: target });
  if (error) return writeError(error, locale);
  // Null: the caller has no DM role
  const kinds: unknown = data;
  return Array.isArray(kinds) ? json({ success: true, onlyWith: kinds.filter((kind) => toCampaignKeyKind(kind) !== null) }) : failure('forbidden', 403, locale);
};

export const PATCH: APIRoute = async (context) => {
  const input = await preamble(context, ['userId', 'role']);
  if (input instanceof Response) return input;
  const { request, targetId, role } = input;
  const { supabase, campaignId, locale } = request;
  if (!isAssignableRole(role)) return failure('invalid', 400, locale);
  const pair = await loadPair(request, targetId);
  if (pair instanceof Response) return pair;
  if (!assignableRoles(pair.actor, pair.target).includes(role)) return failure('forbidden', 403, locale);
  if (pair.target.role === role) return json({ success: true, role });

  const { data, error } = await againAfterDeadlock(() => supabase.from('campaign_members').update({ role }).eq('campaign_id', campaignId).eq('user_id', targetId).select('role'));
  if (error) return writeError(error, locale);
  // RLS hides rows the caller may not update: nothing changed
  return data.length === 0 ? failure('forbidden', 403, locale) : json({ success: true, role });
};

export const DELETE: APIRoute = async (context) => {
  const input = await preamble(context, ['userId']);
  if (input instanceof Response) return input;
  const { request, targetId } = input;
  const { supabase, campaignId, userId, locale } = request;
  if (targetId === userId) {
    // The owner's crown moves to the silver crown in the same transaction
    const { error } = await againAfterDeadlock(() => supabase.rpc('leave_campaign', { p_campaign_id: campaignId }));
    return error ? writeError(error, locale) : json({ success: true });
  }
  const pair = await loadPair(request, targetId);
  if (pair instanceof Response) return pair;
  if (!mayRemoveMember(pair.actor, pair.target)) return failure('forbidden', 403, locale);
  const { data, error } = await againAfterDeadlock(() => supabase.from('campaign_members').delete().eq('campaign_id', campaignId).eq('user_id', targetId).select('user_id'));
  if (error) return writeError(error, locale);
  return data.length === 0 ? failure('forbidden', 403, locale) : json({ success: true });
};
