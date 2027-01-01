/**
 * /api/user/closing: deleting one's own account (plan
 * documentation/20261225_plan_account_deletion.md).
 *
 * GET   the own campaigns with their members, for the warning: who could
 *       carry them on, and who can open what only DMs read
 * POST  `{ password, code?, check? }`: suspends the account at once. About an
 *       hour later the database deletes it; until then the platform can take
 *       it back. Beside the password it asks for a code, as a new password
 *       does (`requiresMfa`, lib/auth/settingsCode.ts). With `check` it only
 *       says whether it would, before the Co-Owners of the campaigns change;
 *       the code shown then counts for ten minutes.
 */
import type { APIContext, APIRoute } from 'astro';
import { artSrcSet, campaignBanner } from '../../../lib/art';
import { toAssetProxyUrl } from '../../../lib/assets';
import { smallCover } from '../../../lib/images/coverFiles';
import { json, readJsonObject } from '../../../lib/http';
import { apiError, logApiError } from '../../../lib/api/errors';
import { allPages, idChunks } from '../../../lib/api/paging';
import { createSupabaseAnonClient, createSupabaseServerClient, createSupabaseServiceClient } from '../../../lib/supabase';
import { readProfileFlags } from '../../../lib/auth/profileFlags';
import { confirmSession, hasFreshCode } from '../../../lib/auth/confirmedSessions';
import { secondFactorOf, showAppCode, showMailCode } from '../../../lib/auth/settingsCode';
import { wantsToStay } from '../../../lib/auth/staySignedIn';
import { noteEvent } from '../../../lib/auth/accountEvents';
import { IN_SETTINGS, takeGuess } from '../../../lib/auth/guessLimit';
import { isUnclear } from '../../../lib/auth/sessionEnd';
import { closeStreamsOf } from '../../../lib/realtime/openStreams';
import { sendSecurityMail } from '../../../lib/mail/security';
import { toCampaignRole } from '../../../lib/campaign/roles';
import type { OwnCampaign } from '../../../lib/closing/client';

const PASSWORD_MAX = 1_000;
const CODE_MAX = 32;

async function signedIn(context: APIContext) {
  const supabase = createSupabaseServerClient(context);
  const { data, error } = await supabase.auth.getUser();
  return error || !data.user ? null : { supabase, user: data.user };
}

/** Accounts that only sign in elsewhere have no password here */
const hasPassword = (identities: readonly { provider: string }[] | undefined): boolean => !identities?.length || identities.some((identity) => identity.provider === 'email');

export const GET: APIRoute = async (context) => {
  const { locale } = context.locals;
  const session = await signedIn(context);
  if (!session) return apiError(locale, 'api.unauthenticated', 401);
  const service = createSupabaseServiceClient();
  if (!service) return apiError(locale, 'closing.errors.loadFailed', 503);
  const { supabase, user } = session;

  const { data: campaigns, error } = await supabase.from('campaigns').select('id, public_id, title, deputy_owner_id, dm_key_version, thumbnail_url, fallback_banner').eq('owner_id', user.id).order('created_at');
  if (error) {
    logApiError('closing', 'Reading the own campaigns failed', error);
    return apiError(locale, 'closing.errors.loadFailed', 500);
  }
  const parts = await Promise.all(
    idChunks(campaigns.map((campaign) => campaign.id)).map((ids) =>
      Promise.all([
        allPages('closing', (from, to) => supabase.from('campaign_members').select('campaign_id, user_id, role').in('campaign_id', ids).order('campaign_id').order('user_id').range(from, to)),
        // Who holds which key is known to the server only; the caller owns these campaigns
        allPages('closing', (from, to) => service.from('campaign_keys').select('campaign_id, user_id, key_version').eq('key_kind', 'dm').in('campaign_id', ids).order('id').range(from, to)),
      ]),
    ),
  );
  const members = parts.flatMap(([rows]) => rows ?? []);
  const people = await Promise.all(idChunks([...new Set(members.map((row) => row.user_id))]).map((ids) => supabase.from('profiles').select('id, display_name, username').in('id', ids)));
  if (parts.some((part) => part.includes(null)) || people.some((page) => page.error)) return apiError(locale, 'closing.errors.loadFailed', 500);
  const names = new Map(people.flatMap((page) => page.data ?? []).map((row) => [row.id, row.display_name || row.username]));
  const keys = new Set(parts.flatMap(([, rows]) => rows ?? []).map((row) => `${row.campaign_id}|${row.user_id}|${row.key_version}`));

  const own: OwnCampaign[] = campaigns.map((campaign) => ({
    id: campaign.id,
    publicId: campaign.public_id,
    title: campaign.title,
    deputyId: campaign.deputy_owner_id,
    // The painting in its smallest size
    picture: smallCover(toAssetProxyUrl(campaign.thumbnail_url)) ?? (artSrcSet(campaignBanner(campaign.fallback_banner), 'webp').split(' ')[0] || null),
    others: members.flatMap((row) => {
      const role = toCampaignRole(row.role);
      return row.campaign_id === campaign.id && row.user_id !== user.id && role && role !== 'owner' ? [{ id: row.user_id, name: names.get(row.user_id) ?? '', role, readsSecrets: campaign.dm_key_version === 0 || keys.has(`${campaign.id}|${row.user_id}|${campaign.dm_key_version}`) }] : [];
    }),
  }));
  return json({ success: true, campaigns: own, needsPassword: hasPassword(user.identities) });
};

export const POST: APIRoute = async (context) => {
  const { locale, t } = context.locals;
  const session = await signedIn(context);
  if (!session) return apiError(locale, 'api.unauthenticated', 401);
  const { supabase, user } = session;
  const body = await readJsonObject(context.request, ['password', 'code', 'check']);
  const password = body.ok ? body.value.password : null;
  const code = body.ok ? (body.value.code ?? '') : null;
  const check = body.ok ? (body.value.check ?? false) : null;
  if (typeof password !== 'string' || password.length > PASSWORD_MAX || typeof code !== 'string' || code.length > CODE_MAX || typeof check !== 'boolean') return apiError(locale, 'api.invalidRequest', body.ok ? 400 : body.status);

  const service = createSupabaseServiceClient();
  const flags = await readProfileFlags(service, user.id);
  if (!service || !flags) return apiError(locale, 'closing.errors.failed', 503);
  const factor = await secondFactorOf('closing', service, user.id, flags.mfaEnabled);
  if (!factor) return apiError(locale, 'api.serverError', 503);
  const { data: stored } = await supabase.auth.getSession();
  const token = stored.session?.access_token;
  // The app's code was shown with `check`, and the same one counts only once
  const shownBefore = factor.active && !check ? await hasFreshCode(service, user.id, token, 'appOrRecovery') : false;
  if (shownBefore === undefined) return apiError(locale, 'api.serverError', 503);
  const needsCode = factor.active && !shownBefore;
  if (needsCode && !code.trim()) return json({ success: false, requiresMfa: true, error: t('closing.errors.codeRequired') }, 400);

  // Checked on a client that keeps nothing, so this session and its second factor stay ([SEC-3])
  const anon = hasPassword(user.identities) ? createSupabaseAnonClient() : null;
  if (hasPassword(user.identities)) {
    if (!anon || !user.email) return apiError(locale, 'closing.errors.failed', 503);
    // One count with the other settings that ask for the password ([SEC-10])
    const guess = takeGuess('password', user.id, IN_SETTINGS);
    if (guess.refused) return apiError(locale, 'auth.guard.tooManyPasswords', 429);
    const { error } = await anon.auth.signInWithPassword({ email: user.email, password });
    if (isUnclear(error)) {
      guess.unchecked();
      logApiError('closing', 'Checking the password failed', error);
      return apiError(locale, 'api.serverError', 503);
    }
    if (error) return apiError(locale, 'closing.errors.password', 403);
    guess.right();
  }
  if (flags.isAdmin) {
    const { count, error } = await service.from('profiles').select('id', { count: 'exact', head: true }).eq('is_admin', true).eq('is_banned', false);
    if (error || count === null) return apiError(locale, 'closing.errors.failed', 500);
    if (count <= 1) return apiError(locale, 'closing.errors.lastAdmin', 409);
  }

  if (needsCode) {
    const shown = await showAppCode('closing', context, { service, userId: user.id, appId: factor.appId, code: code.trim(), on: anon ?? supabase, raises: false });
    if (shown.refusal) return shown.refusal;
    if (!(await confirmSession(service, user.id, token, shown.by, wantsToStay(context)))) {
      await shown.claim?.giveBack();
      return apiError(locale, 'api.serverError', 503);
    }
    if (shown.claim) {
      await noteEvent(context, user.id, 'recoveryCodeUsed');
      void sendSecurityMail(user, 'recoveryCodeUsed', { origin: context.url.origin });
    }
  } else if (!factor.active) {
    const shown = await showMailCode('closing', context, { service, supabase, user, code: code.trim(), sent: t('closing.errors.codeSent') });
    if (shown.refusal) return shown.refusal;
  }

  if (check) return json({ success: true });

  const { error } = await service.rpc('begin_closing_account', { p_user_id: user.id });
  if (error) {
    logApiError('closing', 'Beginning the deletion failed', error);
    return apiError(locale, 'closing.errors.failed', 500);
  }
  closeStreamsOf(user.id);
  void sendSecurityMail(user, 'accountClosing', { origin: context.url.origin });
  return json({ success: true });
};
