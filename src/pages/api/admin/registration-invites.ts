/**
 * Registration links (closed alpha): list, create, revoke. Admins only; the
 * tables have no RLS policies, so everything goes through the service role.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServiceClient } from '../../../lib/supabase';
import { getClientIp, logAdminAction } from '../../../lib/audit';
import { parseRegistrationInviteInput, type RegistrationInviteSummary } from '../../../lib/auth/registrationInvites';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const GET: APIRoute = async ({ locals }) => {
  if (!locals.user?.isAdmin) return json({ error: 'forbidden' }, 403);
  const db = createSupabaseServiceClient();
  if (!db) return json({ error: 'serviceUnavailable' }, 500);

  const { data, error } = await db
    .from('registration_invites')
    .select('id, code, note, expires_at, max_uses, use_count, revoked_at, created_at, campaign_invites(campaigns(title)), registration_invite_uses(user_id)')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) return json({ error: 'loadFailed' }, 500);

  const userIds = [...new Set((data ?? []).flatMap((row) => row.registration_invite_uses.map((use) => use.user_id)))];
  const usernames = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles } = await db.from('profiles').select('id, username').in('id', userIds);
    for (const profile of profiles ?? []) usernames.set(profile.id, profile.username ?? '');
  }

  const invites: RegistrationInviteSummary[] = (data ?? []).map((row) => ({
    id: row.id,
    code: row.code,
    note: row.note,
    expiresAt: row.expires_at,
    maxUses: row.max_uses,
    useCount: row.use_count,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    campaignTitle: row.campaign_invites?.campaigns?.title ?? null,
    usernames: row.registration_invite_uses.map((use) => usernames.get(use.user_id) ?? '').filter(Boolean),
  }));
  return json({ invites });
};

export const POST: APIRoute = async ({ locals, request }) => {
  if (!locals.user?.isAdmin) return json({ error: 'forbidden' }, 403);
  const db = createSupabaseServiceClient();
  if (!db) return json({ error: 'serviceUnavailable' }, 500);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalidRequest' }, 400);
  }
  const input = parseRegistrationInviteInput(body);
  if (typeof input === 'string') return json({ error: input }, 400);

  let campaignInviteId: string | null = null;
  if (input.campaignInviteCode) {
    const { data: campaignInvite } = await db
      .from('campaign_invites')
      .select('id, expires_at, revoked_at, max_uses, use_count')
      .eq('code', input.campaignInviteCode)
      .maybeSingle();
    const usable =
      campaignInvite &&
      !campaignInvite.revoked_at &&
      new Date(campaignInvite.expires_at).getTime() > Date.now() &&
      (campaignInvite.max_uses === null || campaignInvite.use_count < campaignInvite.max_uses);
    if (!usable) return json({ error: 'campaignInviteInvalid' }, 400);
    campaignInviteId = campaignInvite.id;
  }

  const { data: created, error } = await db
    .from('registration_invites')
    .insert({
      note: input.note,
      max_uses: input.maxUses,
      expires_at: new Date(Date.now() + input.expiryDays * 86_400_000).toISOString(),
      campaign_invite_id: campaignInviteId,
      created_by: locals.user.id,
    })
    .select('id, code')
    .single();
  if (error || !created) return json({ error: 'createFailed' }, 500);

  await logAdminAction({
    adminId: locals.user.id,
    action: 'registration_invite.create',
    targetType: 'system',
    targetId: created.id,
    metadata: { expiryDays: input.expiryDays, maxUses: input.maxUses, coupled: campaignInviteId !== null },
    ipAddress: getClientIp(request),
    client: db,
  });
  return json({ id: created.id, code: created.code }, 201);
};

/** Revokes a link; the row stays for the overview of who registered through it */
export const DELETE: APIRoute = async ({ locals, request }) => {
  if (!locals.user?.isAdmin) return json({ error: 'forbidden' }, 403);
  const db = createSupabaseServiceClient();
  if (!db) return json({ error: 'serviceUnavailable' }, 500);

  let id: unknown;
  try {
    ({ id } = (await request.json()) as { id?: unknown });
  } catch {
    return json({ error: 'invalidRequest' }, 400);
  }
  if (typeof id !== 'string' || !UUID.test(id)) return json({ error: 'invalidRequest' }, 400);

  const { error } = await db
    .from('registration_invites')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .is('revoked_at', null);
  if (error) return json({ error: 'revokeFailed' }, 500);

  await logAdminAction({
    adminId: locals.user.id,
    action: 'registration_invite.revoke',
    targetType: 'system',
    targetId: id,
    ipAddress: getClientIp(request),
    client: db,
  });
  return json({ success: true });
};
