/**
 * Keeping an account whose deletion was asked for (plan
 * documentation/20261225_plan_account_deletion.md, section 8): a whole
 * sign-in within the three days ends the wish. The middleware asks with each
 * request of such an account; the database decides what counts as one and
 * answers `true` once. Then the person gets a mail, and the next page says it
 * until they close it (AccountKept.astro).
 */
import type { User } from '@supabase/supabase-js';
import type { AstroCookies } from 'astro';
import { logApiError } from '../api/errors';
import { sendSecurityMail } from '../mail/security';
import { createSupabaseServiceClient } from '../supabase';
import { KEPT_COOKIE } from './keptNote';


const KEPT_COOKIE_SECONDS = 24 * 60 * 60;

export async function keepAccount(context: { cookies: AstroCookies; url: URL }, user: Pick<User, 'id' | 'email' | 'user_metadata'>): Promise<void> {
  const service = createSupabaseServiceClient();
  if (!service) return;
  const { data, error } = await service.rpc('keep_account', { p_user_id: user.id });
  // The next request asks again, and the job of the database does too
  if (error) return logApiError('closing', 'Keeping an account failed', error);
  if (data !== true) return;
  context.cookies.set(KEPT_COOKIE, '1', { path: '/', maxAge: KEPT_COOKIE_SECONDS, sameSite: 'lax', httpOnly: false });
  void sendSecurityMail(user, 'accountKept', { origin: context.url.origin });
}
