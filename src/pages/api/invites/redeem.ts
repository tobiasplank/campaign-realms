/**
 * POST /api/invites/redeem: joins a campaign with an invite code
 * (redeem_campaign_invite, [DB-6]).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { json, readJsonOrNull } from '../../../lib/http';
import { hasOnly, isObject, isText } from '../../../lib/validate';
import { campaignWelcomePath, isInviteCode, normalizeInviteCode, toInviteErrorKey } from '../../../lib/campaign/invites';
import { limitErrorResponse } from '../../../lib/storage/media';

/*
 * Redeems an invite code for the signed-in user. All checks (expiry, revocation,
 * use limit, free seats) run atomically in public.redeem_campaign_invite().
 */
export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: 'unauthenticated' }, 401);

  const body = await readJsonOrNull(context.request);
  if (!isObject(body) || !hasOnly(body, ['code']) || !isText(body.code, 64)) {
    return json({ success: false, error: 'invite_invalid' }, 400);
  }
  const input = body.code;

  const code = normalizeInviteCode(input);
  if (!isInviteCode(code)) return json({ success: false, error: 'invite_invalid' }, 400);

  const { data: publicId, error } = await supabase.rpc('redeem_campaign_invite', { p_code: code });

  const limit = limitErrorResponse(error, context.locals.locale);
  if (limit) return limit;
  if (error || !publicId) {
    const key = toInviteErrorKey(error?.message);
    return json({ success: false, error: key }, key === 'invite_unknown' ? 500 : 409);
  }
  return json({ success: true, redirect: campaignWelcomePath(publicId) });
};
