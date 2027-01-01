/**
 * Campaign and DM keys of one campaign (plan section 6.3, phase 8a).
 *
 * GET     key state for the caller: current versions and key checks, the
 *         caller's own wrapped copies and the members still waiting for a
 *         key the caller holds. Beside it `heldByOthers`: the keys another
 *         member holds; without one nobody hands them on. `dmKeyGone`: no copy
 *         of the DM key is left at all, it went with a deleted account.
 *         ?older=1  the caller's own copies of earlier versions instead, to
 *         read what a paused fight holds from before a key change.
 * POST    { action: 'rotate', keyKind, fromVersion, keyCheck, wrappedKey, dmPublicKeys?, rewrapped?, rewrappedContent? }
 *         creates version 1 (new campaign) or the next version with every
 *         campaign grant of that kind re-wrapped (rotation): character grants
 *         in `rewrapped`, campaign content grants in `rewrappedContent`;
 *         DM roles only.
 * POST    { action: 'distribute', keys: [{ userId, keyKind, keyVersion, wrappedKey }] }
 *         hands copies to waiting members. Copies someone else delivered
 *         first are skipped.
 * POST    { action: 'set-aside', keyKind } marks the caller's own copy, which
 *         does not open, so another member delivers a new one beside it;
 *         `setAside: false` when nobody could.
 * POST    { action: 'restart', keyKind, fromVersion, keyCheck, wrappedKey, dmPublicKeys? }
 *         the next version when nobody holds the current one any more; what
 *         that one sealed stays closed. DM roles only.
 * POST    { action: 'replace-lost', keyKind: 'dm', ... } the same after a take-over, for the
 *         owner and only while nobody has a copy of any version of the DM key.
 *
 * The server only checks sizes, versions and roles; it never sees a key.
 */
import type { APIContext, APIRoute } from 'astro';
import { resolveLocale, type Locale, translate } from '../../../../i18n';
import { json, readJsonBody } from '../../../../lib/http';
import { hasOnly, objectWith } from '../../../../lib/validate';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { UUID } from '../../../../lib/characters/server';
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../../../../lib/characters/wire';
import { HYBRID_WRAPPED_BYTES, SYMMETRIC_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { CAMPAIGN_KEY_KINDS, toCampaignKeyKind } from '../../../../types/database.types';
import { loadRotationGrants, parseRewrapped, ROTATION_BODY_BYTES } from '../../../../lib/campaign/keyGrantsServer';
import type { CampaignContentGrant, CampaignGrant, CampaignKeyRecipient, CampaignKeyState } from '../../../../lib/campaign/keys';
import { errorCode } from '../../../../lib/api/errors';

const MAX_KEYS_PER_REQUEST = 50;
const KEY_CHECK_BYTES = 32;
/** Earlier versions sent at once per key, the latest first; the database keeps as many (`private.max_campaign_key_copies`) */
const OLDER_KEYS_MAX = 200;

const fail = (key: string, status: number, locale: Locale): Response =>
  json({ success: false, error: translate(locale, `campaignKeys.errors.${key}`) }, status);

function writeError(error: { code?: string | null; message?: string | null; details?: string | null }, locale: Locale): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  if (error.code === '40001') return fail('conflict', 409, locale);
  if (error.code === '42501') return fail('forbidden', 403, locale);
  if (error.code === '23514' || error.code === '22023' || error.code === '22P02' || error.code === '23503') return fail('invalidRequest', 400, locale);
  console.error('[campaign-keys] Write failed:', error.code);
  return fail('saveFailed', 500, locale);
}

/** Signed-in user and a well-formed campaign id, or the response to send instead */
async function keyRequest(context: APIContext) {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('signInRequired', 401, locale);
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return fail('notFound', 404, locale);
  return { supabase, userId: user.id, locale, campaignId };
}

const isWrappedKey = (value: unknown): value is string => base64ByteLength(value, HYBRID_WRAPPED_BYTES) === HYBRID_WRAPPED_BYTES;
const isPositiveInt = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

export const GET: APIRoute = async (context) => {
  const request = await keyRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale, campaignId } = request;

  const [{ data: campaign, error: campaignError }, { data: member, error: memberError }] = await Promise.all([
    supabase.from('campaigns').select('id, campaign_key_version, dm_key_version, campaign_key_check, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem, campaign_key_rotation_required, dm_key_rotation_required').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (campaignError || memberError) {
    console.error('[campaign-keys] Campaign failed:', errorCode(campaignError ?? memberError));
    return fail('loadFailed', 500, locale);
  }
  if (!campaign || !member) return fail('notFound', 404, locale);

  const role = toCampaignRole(member.role);
  if (context.url.searchParams.has('older')) {
    const current = { campaign: campaign.campaign_key_version, dm: campaign.dm_key_version };
    // Each key for itself, so many versions of one never push out those of the other
    const loaded = await Promise.all(
      CAMPAIGN_KEY_KINDS.filter((kind) => kind === 'campaign' || isCampaignDm(role)).map(async (kind) => ({
        kind,
        ...(await supabase
          .from('campaign_keys')
          .select('key_version, wrapped_key')
          .eq('campaign_id', campaignId)
          .eq('user_id', userId)
          .eq('key_kind', kind)
          .lt('key_version', current[kind])
          .order('key_version', { ascending: false })
          .limit(OLDER_KEYS_MAX)),
      })),
    );
    const error = loaded.find((part) => part.error)?.error;
    if (error) {
      console.error('[campaign-keys] Older keys failed:', errorCode(error));
      return fail('loadFailed', 500, locale);
    }
    const older = loaded.flatMap(({ kind, data }) =>
      (data ?? []).flatMap((row) => {
        const wrappedKey = byteaToBase64(row.wrapped_key);
        return wrappedKey ? [{ keyKind: kind, keyVersion: row.key_version, wrappedKey }] : [];
      }),
    );
    return json({ success: true, older });
  }
  const [{ data: ownRows, error: ownError }, { data: recipientRows, error: recipientError }, { data: held, error: heldError }] = await Promise.all([
    supabase
      .from('campaign_keys')
      .select('key_kind, key_version, wrapped_key')
      .eq('campaign_id', campaignId)
      .eq('user_id', userId)
      .in('key_version', [campaign.campaign_key_version, campaign.dm_key_version])
      .is('broken_at', null),
    supabase.rpc('campaign_key_recipients', { p_campaign_id: campaignId }),
    supabase.rpc('campaign_keys_held_by_others', { p_campaign_id: campaignId }),
  ]);
  // Without this the member would read that they have no key
  if (ownError) {
    console.error('[campaign-keys] Own keys failed:', errorCode(ownError));
    return fail('loadFailed', 500, locale);
  }
  if (heldError) console.error('[campaign-keys] Holders failed:', errorCode(heldError));
  if (recipientError) console.error('[campaign-keys] Recipients failed:', errorCode(recipientError));

  const versions = { campaign: campaign.campaign_key_version, dm: campaign.dm_key_version };
  const own: CampaignKeyState['own'] = { campaign: null, dm: null };
  for (const row of ownRows ?? []) {
    const kind = toCampaignKeyKind(row.key_kind);
    if (kind && row.key_version === versions[kind]) own[kind] = byteaToBase64(row.wrapped_key);
  }

  // Rare: a DM without the key, and nobody else has it either
  const unheld = isCampaignDm(role) && versions.dm > 0 && !own.dm && held && !held.includes('dm');
  const { data: dmKeyGone, error: goneError } = unheld ? await supabase.rpc('campaign_dm_key_gone', { p_campaign_id: campaignId }) : { data: false, error: null };
  if (goneError) console.error('[campaign-keys] Looking for copies of the DM key failed:', errorCode(goneError));

  const recipients: CampaignKeyRecipient[] = [];
  for (const row of recipientRows ?? []) {
    const kind = toCampaignKeyKind(row.key_kind);
    if (!kind || !UUID.test(row.user_id) || !row.public_key_x25519 || !row.public_key_mlkem) continue;
    recipients.push({
      userId: row.user_id,
      keyKind: kind,
      keyVersion: row.key_version,
      publicKeys: { x25519PublicKey: row.public_key_x25519, mlkemPublicKey: row.public_key_mlkem },
    });
  }

  // DM roles that rotate a key need every campaign grant of the characters and of the content.
  const isDm = isCampaignDm(role);
  const rotation = { campaign: campaign.campaign_key_rotation_required, dm: campaign.dm_key_rotation_required };
  const due = isDm ? CAMPAIGN_KEY_KINDS.filter((kind) => rotation[kind]) : [];
  const loaded = await Promise.all(due.map((kind) => loadRotationGrants(supabase, campaignId, kind, versions[kind])));
  const grants: CampaignGrant[] = [];
  const contentGrants: CampaignContentGrant[] = [];
  for (const part of loaded) {
    if (!part) return fail('loadFailed', 500, locale);
    grants.push(...part.grants);
    contentGrants.push(...part.contentGrants);
  }

  const state: CampaignKeyState = {
    campaignId,
    isDm,
    rotation,
    grants,
    contentGrants,
    versions,
    checks: { campaign: byteaToBase64(campaign.campaign_key_check), dm: byteaToBase64(campaign.dm_key_check) },
    dmPublicKeys:
      campaign.dm_public_key_x25519 && campaign.dm_public_key_mlkem
        ? { x25519PublicKey: campaign.dm_public_key_x25519, mlkemPublicKey: campaign.dm_public_key_mlkem }
        : null,
    own,
    recipients,
  };
  // Beside the state, whose parser in pages of older releases knows no other field
  return json({ success: true, state, ...(held ? { heldByOthers: held.filter((kind) => toCampaignKeyKind(kind) !== null) } : {}), ...(dmKeyGone === true ? { dmKeyGone } : {}) });
};

export const POST: APIRoute = async (context) => {
  const request = await keyRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const body = await readJsonBody(context.request, ROTATION_BODY_BYTES);
  if (!body.ok) return fail(body.status === 413 ? 'tooLarge' : 'invalidRequest', body.status, locale);
  const input = objectWith(body.value, ['action', 'keyKind', 'fromVersion', 'keyCheck', 'wrappedKey', 'dmPublicKeys', 'rewrapped', 'rewrappedContent', 'keys']);
  if (!input) return fail('invalidRequest', 400, locale);

  if (input.action === 'set-aside' && hasOnly(input, ['action', 'keyKind'])) {
    const keyKind = toCampaignKeyKind(input.keyKind);
    if (!keyKind) return fail('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('set_aside_campaign_key', { p_campaign_id: campaignId, p_key_kind: keyKind });
    return error ? writeError(error, locale) : json({ success: true, setAside: data });
  }

  const replacesLost = input.action === 'replace-lost' && input.keyKind === 'dm';
  const restarts = (input.action === 'restart' || replacesLost) && !('rewrapped' in input) && !('rewrappedContent' in input);
  if ((input.action === 'rotate' || restarts) && !('keys' in input)) {
    const keyKind = toCampaignKeyKind(input.keyKind);
    const fromVersion = input.fromVersion;
    if (
      !keyKind ||
      !Number.isInteger(fromVersion) ||
      (fromVersion as number) < 0 ||
      base64ByteLength(input.keyCheck, KEY_CHECK_BYTES) !== KEY_CHECK_BYTES ||
      !isWrappedKey(input.wrappedKey)
    ) {
      return fail('invalidRequest', 400, locale);
    }
    const dmPublicKeys = input.dmPublicKeys === undefined ? {} : objectWith(input.dmPublicKeys, ['x25519PublicKey', 'mlkemPublicKey']);
    if (!dmPublicKeys) return fail('invalidRequest', 400, locale);
    const x25519 = dmPublicKeys.x25519PublicKey;
    const mlkem = dmPublicKeys.mlkemPublicKey;
    if ((keyKind === 'dm') !== (typeof x25519 === 'string' && typeof mlkem === 'string')) return fail('invalidRequest', 400, locale);
    const key = {
      p_campaign_id: campaignId,
      p_key_kind: keyKind,
      p_from_version: fromVersion as number,
      p_key_check: base64ToBytea(input.keyCheck as string),
      p_wrapped_key: base64ToBytea(input.wrappedKey),
      ...(keyKind === 'dm' ? { p_dm_public_key_x25519: x25519 as string, p_dm_public_key_mlkem: mlkem as string } : {}),
    };
    if (restarts) {
      const { p_key_kind: _kind, ...dmKey } = key;
      const { data, error } = replacesLost
        ? await supabase.rpc('replace_lost_dm_key', { ...dmKey, p_dm_public_key_x25519: x25519 as string, p_dm_public_key_mlkem: mlkem as string })
        : await supabase.rpc('restart_campaign_key', key);
      // Somebody received or created a key in the meantime, or still has a copy
      if (error?.details === 'key_held_by_others') return fail('conflict', 409, locale);
      return error ? writeError(error, locale) : json({ success: true, keyVersion: data });
    }
    const grantBytes = keyKind === 'dm' ? HYBRID_WRAPPED_BYTES : SYMMETRIC_WRAPPED_BYTES;
    const cleaned = parseRewrapped(input.rewrapped, grantBytes);
    const cleanedContent = parseRewrapped(input.rewrappedContent, grantBytes);
    if (!cleaned || !cleanedContent) return fail('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('rotate_campaign_key', {
      ...key,
      p_rewrapped: cleaned,
      p_rewrapped_content: cleanedContent,
    });
    if (error) return writeError(error, locale);
    return json({ success: true, keyVersion: data });
  }

  if (input.action === 'distribute' && hasOnly(input, ['action', 'keys'])) {
    if (!Array.isArray(input.keys) || input.keys.length === 0 || input.keys.length > MAX_KEYS_PER_REQUEST) {
      return fail('invalidRequest', 400, locale);
    }
    const rows = [];
    for (const entry of input.keys as unknown[]) {
      const item = objectWith(entry, ['userId', 'keyKind', 'keyVersion', 'wrappedKey']);
      const keyKind = toCampaignKeyKind(item?.keyKind);
      if (!item || !keyKind || typeof item.userId !== 'string' || !UUID.test(item.userId) || !isPositiveInt(item.keyVersion) || !isWrappedKey(item.wrappedKey)) {
        return fail('invalidRequest', 400, locale);
      }
      rows.push({
        campaign_id: campaignId,
        user_id: item.userId,
        key_kind: keyKind,
        key_version: item.keyVersion,
        wrapped_key: base64ToBytea(item.wrappedKey),
      });
    }
    // No upsert: ON CONFLICT also checks the SELECT policy, and the caller can't read other members' keys.
    // A row another DM delivered in the meantime is a unique violation and counts as delivered.
    let delivered = 0;
    for (const row of rows) {
      const { error } = await supabase.from('campaign_keys').insert(row);
      if (error && error.code !== '23505') return writeError(error, locale);
      if (!error) delivered += 1;
    }
    return json({ success: true, delivered });
  }

  return fail('invalidRequest', 400, locale);
};
