/**
 * Campaign and DM keys of one campaign (plan section 6.3, phase 8a).
 *
 * GET     key state for the caller: current versions and key checks, the
 *         caller's own wrapped copies and the members still waiting for a
 *         key the caller holds.
 * POST    { action: 'rotate', keyKind, fromVersion, keyCheck, wrappedKey, dmPublicKeys? }
 *         creates version 1 (new campaign) or the next version; DM roles only.
 * POST    { action: 'distribute', keys: [{ userId, keyKind, keyVersion, wrappedKey }] }
 *         hands copies to waiting members. Copies someone else delivered
 *         first are skipped.
 * DELETE  { keyKind, keyVersion } discards the caller's own copy when it
 *         can't be opened, so another member can deliver it again.
 *
 * The server only checks sizes, versions and roles; it never sees a key.
 */
import type { APIContext, APIRoute } from 'astro';
import { t, resolveLocale, type Locale } from '../../../../i18n';
import { json } from '../../../../lib/http';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { UUID } from '../../../../lib/characters/server';
import { base64ByteLength, base64ToBytea, byteaToBase64, readJsonBody } from '../../../../lib/characters/wire';
import { HYBRID_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { toCampaignKeyKind } from '../../../../types/database.types';
import type { CampaignKeyRecipient, CampaignKeyState } from '../../../../lib/campaign/keys';

const MAX_BODY_BYTES = 128_000;
const MAX_KEYS_PER_REQUEST = 50;
const KEY_CHECK_BYTES = 32;

const fail = (key: string, status: number, locale: Locale): Response =>
  json({ success: false, error: t(`campaignKeys.errors.${key}`, {}, locale) }, status);

function writeError(error: { code?: string | null; message?: string | null; details?: string | null }, locale: Locale): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  if (error.code === '40001') return fail('conflict', 409, locale);
  if (error.code === '42501') return fail('forbidden', 403, locale);
  if (error.code === '23514' || error.code === '22023' || error.code === '22P02' || error.code === '23503') return fail('invalidRequest', 400, locale);
  console.error('[campaign-keys] Write failed:', error.code, error.message);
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

  const [{ data: campaign }, { data: member }] = await Promise.all([
    supabase.from('campaigns').select('id, campaign_key_version, dm_key_version, campaign_key_check, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (!campaign || !member) return fail('notFound', 404, locale);

  const role = toCampaignRole(member.role);
  const [{ data: ownRows }, { data: recipientRows, error: recipientError }] = await Promise.all([
    supabase
      .from('campaign_keys')
      .select('key_kind, key_version, wrapped_key')
      .eq('campaign_id', campaignId)
      .eq('user_id', userId)
      .in('key_version', [campaign.campaign_key_version, campaign.dm_key_version]),
    supabase.rpc('campaign_key_recipients', { p_campaign_id: campaignId }),
  ]);
  if (recipientError) console.error('[campaign-keys] Recipients failed:', recipientError.message);

  const versions = { campaign: campaign.campaign_key_version, dm: campaign.dm_key_version };
  const own: CampaignKeyState['own'] = { campaign: null, dm: null };
  for (const row of ownRows ?? []) {
    const kind = toCampaignKeyKind(row.key_kind);
    if (kind && row.key_version === versions[kind]) own[kind] = byteaToBase64(row.wrapped_key);
  }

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

  const state: CampaignKeyState = {
    campaignId,
    isDm: isCampaignDm(role),
    versions,
    checks: { campaign: byteaToBase64(campaign.campaign_key_check), dm: byteaToBase64(campaign.dm_key_check) },
    dmPublicKeys:
      campaign.dm_public_key_x25519 && campaign.dm_public_key_mlkem
        ? { x25519PublicKey: campaign.dm_public_key_x25519, mlkemPublicKey: campaign.dm_public_key_mlkem }
        : null,
    own,
    recipients,
  };
  return json({ success: true, state });
};

export const POST: APIRoute = async (context) => {
  const request = await keyRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return fail(body.status === 413 ? 'tooLarge' : 'invalidRequest', body.status, locale);
  const input = body.value as Record<string, unknown> | null;
  if (!input || typeof input !== 'object') return fail('invalidRequest', 400, locale);

  if (input.action === 'rotate') {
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
    const dmPublicKeys = input.dmPublicKeys as Record<string, unknown> | null | undefined;
    const x25519 = dmPublicKeys?.x25519PublicKey;
    const mlkem = dmPublicKeys?.mlkemPublicKey;
    if ((keyKind === 'dm') !== (typeof x25519 === 'string' && typeof mlkem === 'string')) return fail('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('rotate_campaign_key', {
      p_campaign_id: campaignId,
      p_key_kind: keyKind,
      p_from_version: fromVersion as number,
      p_key_check: base64ToBytea(input.keyCheck as string),
      p_wrapped_key: base64ToBytea(input.wrappedKey),
      ...(keyKind === 'dm' ? { p_dm_public_key_x25519: x25519 as string, p_dm_public_key_mlkem: mlkem as string } : {}),
    });
    if (error) return writeError(error, locale);
    return json({ success: true, keyVersion: data });
  }

  if (input.action === 'distribute') {
    if (!Array.isArray(input.keys) || input.keys.length === 0 || input.keys.length > MAX_KEYS_PER_REQUEST) {
      return fail('invalidRequest', 400, locale);
    }
    const rows = [];
    for (const entry of input.keys as unknown[]) {
      const item = entry as Record<string, unknown> | null;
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
    const { error } = await supabase
      .from('campaign_keys')
      .upsert(rows, { onConflict: 'campaign_id,user_id,key_kind,key_version', ignoreDuplicates: true });
    if (error) return writeError(error, locale);
    return json({ success: true, delivered: rows.length });
  }

  return fail('invalidRequest', 400, locale);
};

export const DELETE: APIRoute = async (context) => {
  const request = await keyRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale, campaignId } = request;

  const body = await readJsonBody(context.request, 1_000);
  if (!body.ok) return fail('invalidRequest', body.status, locale);
  const input = body.value as Record<string, unknown> | null;
  const keyKind = toCampaignKeyKind(input?.keyKind);
  if (!keyKind || !isPositiveInt(input?.keyVersion)) return fail('invalidRequest', 400, locale);

  const { error } = await supabase
    .from('campaign_keys')
    .delete()
    .eq('campaign_id', campaignId)
    .eq('user_id', userId)
    .eq('key_kind', keyKind)
    .eq('key_version', input.keyVersion as number);
  if (error) return writeError(error, locale);
  return json({ success: true });
};
