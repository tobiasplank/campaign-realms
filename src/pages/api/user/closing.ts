/**
 * /api/user/closing: deleting one's own account (plan
 * documentation/20261225_plan_account_deletion.md).
 *
 * GET   the own campaigns with their members, for the warning: who could
 *       carry them on, and who can open what only DMs read
 * POST  `{ password, code?, check?, heirs?, keptAt? }`: notes the wish and ends every
 *       session. For three days nothing else changes, and a whole sign-in
 *       ends the wish (lib/closing/kept.ts); then the database deletes the
 *       account. Beside the password it asks for a code, as a new password
 *       does (`requiresMfa`, lib/auth/settingsCode.ts). With `check` it only
 *       says whether it would, before the page agrees to what is lost;
 *       the code shown then counts for ten minutes. Without it, `heirs` says
 *       who takes over each own campaign as the page shows it (null: nobody),
 *       with the DM key wrapped for them where they lack it; when that has
 *       changed the account stays (409, `heirsChanged`). `keptAt` is what GET
 *       said: a page from before a change of mind asks for nothing any more
 *       (409, `keptMeanwhile`). Answers with `deletesAt`.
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
import { graceEnd, UNCLEAR_STATUS, type HeirsShown, type OwnCampaign } from '../../../lib/closing/client';
import { base64ByteLength } from '../../../lib/characters/wire';
import { HYBRID_WRAPPED_BYTES } from '../../../lib/crypto/keyWrap';
import { hasOnly, isObject, isText, isUuid } from '../../../lib/validate';

const PASSWORD_MAX = 1_000;
const CODE_MAX = 32;
/** Far more than anybody may own */
const HEIRS_MAX = 1_000;

const isHeirKey = (value: unknown): boolean =>
  isObject(value) && hasOnly(value, ['version', 'wrapped', 'recipient']) && Number.isInteger(value.version) && Number(value.version) > 0 && Number(value.version) < 2 ** 31 && base64ByteLength(value.wrapped, HYBRID_WRAPPED_BYTES) === HYBRID_WRAPPED_BYTES && isText(value.recipient, 64);
const isHeir = (value: unknown): boolean => value === null || (isObject(value) && hasOnly(value, ['id', 'key']) && isUuid(value.id) && (value.key === null || isHeirKey(value.key)));
const isHeirsShown = (value: unknown): value is HeirsShown => isObject(value) && Object.keys(value).length <= HEIRS_MAX && Object.entries(value).every(([id, heir]) => isUuid(id) && isHeir(heir));
/** As the database wrote it, to the microsecond */
const isKeptAt = (value: unknown): value is string | null => value === null || (isText(value, 40) && /^\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(Date.parse(value)));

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

  const { data: profile, error: profileError } = await service.from('profiles').select('closing_kept_at').eq('id', user.id).single();
  if (profileError) {
    logApiError('closing', 'Reading the own profile failed', profileError);
    return apiError(locale, 'closing.errors.loadFailed', 500);
  }
  const { data: campaigns, error } = await supabase.from('campaigns').select('id, public_id, title, deputy_owner_id, dm_key_version, thumbnail_url, fallback_banner').eq('owner_id', user.id).order('created_at');
  if (error) {
    logApiError('closing', 'Reading the own campaigns failed', error);
    return apiError(locale, 'closing.errors.loadFailed', 500);
  }
  const parts = await Promise.all(
    idChunks(campaigns.map((campaign) => campaign.id)).map((ids) =>
      Promise.all([
        allPages('closing', (from, to) => supabase.from('campaign_members').select('campaign_id, user_id, role').in('campaign_id', ids).order('campaign_id').order('user_id').range(from, to)),
        // Who holds which key is known to the server only; the caller owns these campaigns. A copy its holder can't open is none
        allPages('closing', (from, to) => service.from('campaign_keys').select('campaign_id, user_id, key_version').eq('key_kind', 'dm').is('broken_at', null).in('campaign_id', ids).order('id').range(from, to)),
      ]),
    ),
  );
  const members = parts.flatMap(([rows]) => rows ?? []);
  const people = await Promise.all(idChunks([...new Set(members.map((row) => row.user_id))]).map((ids) => Promise.all([
    supabase.from('profiles').select('id, display_name, username, public_key_x25519, public_key_mlkem').in('id', ids),
    // Suspended, or going as well: the crown would pass them by
    service.from('profiles').select('id').in('id', ids).or('is_banned.is.true,closing_since.not.is.null'),
  ])));
  if (parts.some((part) => part.includes(null)) || people.some((pages) => pages.some((page) => page.error))) return apiError(locale, 'closing.errors.loadFailed', 500);
  const names = new Map(people.flatMap(([page]) => page.data ?? []).map((row) => [row.id, row.display_name || row.username]));
  const publicKeys = new Map(people.flatMap(([page]) => page.data ?? []).map((row) => [row.id, row.public_key_x25519 && row.public_key_mlkem ? { x25519PublicKey: row.public_key_x25519, mlkemPublicKey: row.public_key_mlkem } : null]));
  const unfit = new Set(people.flatMap(([, page]) => page.data ?? []).map((row) => row.id));
  const keys = new Set(parts.flatMap(([, rows]) => rows ?? []).map((row) => `${row.campaign_id}|${row.user_id}|${row.key_version}`));

  const own: OwnCampaign[] = campaigns.map((campaign) => ({
    id: campaign.id,
    publicId: campaign.public_id,
    title: campaign.title,
    deputyId: campaign.deputy_owner_id,
    dmKeyVersion: campaign.dm_key_version,
    // The painting in its smallest size
    picture: smallCover(toAssetProxyUrl(campaign.thumbnail_url)) ?? (artSrcSet(campaignBanner(campaign.fallback_banner), 'webp').split(' ')[0] || null),
    others: members.flatMap((row) => {
      const role = toCampaignRole(row.role);
      return row.campaign_id === campaign.id && row.user_id !== user.id && role && role !== 'owner' ? [{ id: row.user_id, name: names.get(row.user_id) ?? '', role, mayOwn: !unfit.has(row.user_id), readsSecrets: campaign.dm_key_version === 0 || keys.has(`${campaign.id}|${row.user_id}|${campaign.dm_key_version}`), publicKeys: publicKeys.get(row.user_id) ?? null }] : [];
    }),
  }));
  return json({ success: true, campaigns: own, needsPassword: hasPassword(user.identities), keptAt: profile.closing_kept_at });
};

export const POST: APIRoute = async (context) => {
  const { locale, t } = context.locals;
  const session = await signedIn(context);
  if (!session) return apiError(locale, 'api.unauthenticated', 401);
  const { supabase, user } = session;
  const body = await readJsonObject(context.request, ['password', 'code', 'check', 'heirs', 'keptAt']);
  const password = body.ok ? body.value.password : null;
  const code = body.ok ? (body.value.code ?? '') : null;
  const check = body.ok ? (body.value.check ?? false) : null;
  const heirs = body.ok ? body.value.heirs : undefined;
  const keptAt = body.ok ? body.value.keptAt : undefined;
  if (typeof password !== 'string' || password.length > PASSWORD_MAX || typeof code !== 'string' || code.length > CODE_MAX || typeof check !== 'boolean' || (check ? heirs !== undefined || keptAt !== undefined : !isHeirsShown(heirs) || !isKeptAt(keptAt))) return apiError(locale, 'api.invalidRequest', body.ok ? 400 : body.status);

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
    const { count, error } = await service.from('profiles').select('id', { count: 'exact', head: true }).eq('is_admin', true).eq('is_banned', false).is('closing_since', null);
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

  const { data: since, error } = await service.rpc('request_account_deletion', { p_user_id: user.id, p_heirs: isHeirsShown(heirs) ? heirs : {}, ...(isKeptAt(keptAt) && keptAt ? { p_kept_at: keptAt } : {}) });
  if (error?.details === 'kept_meanwhile') return apiError(locale, 'closing.errors.keptMeanwhile', 409);
  if (error?.details === 'heirs_changed') return apiError(locale, 'closing.errors.heirsChanged', 409);
  if (error) {
    logApiError('closing', 'Asking for the deletion failed', error);
    // Without an error of Postgres itself the answer got lost, and the deletion may be noted
    if (!/^[0-9A-Z]{5}$/.test(error.code)) return apiError(locale, 'closing.errors.unclear', UNCLEAR_STATUS);
    return apiError(locale, 'closing.errors.failed', 500);
  }
  closeStreamsOf(user.id);
  const deletesAt = graceEnd(since);
  void sendSecurityMail(user, 'accountClosing', { origin: context.url.origin, until: deletesAt });
  return json({ success: true, deletesAt: deletesAt.toISOString() });
};
