/**
 * Campaign and DM keys of one campaign (plan section 6.3, phase 8a).
 *
 * GET     key state for the caller: current versions and key checks, the
 *         caller's own wrapped copies and the members still waiting for a
 *         key the caller holds.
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
 * DELETE  { keyKind, keyVersion } discards the caller's own copy when it
 *         can't be opened, so another member can deliver it again.
 *
 * The server only checks sizes, versions and roles; it never sees a key.
 */
import type { APIContext, APIRoute } from 'astro';
import { resolveLocale, type Locale, translate } from '../../../../i18n';
import { json, readJsonBody, readJsonObject } from '../../../../lib/http';
import { hasOnly, objectWith } from '../../../../lib/validate';
import { limitErrorResponse } from '../../../../lib/storage/media';
import { createSupabaseServerClient } from '../../../../lib/supabase';
import { UUID } from '../../../../lib/characters/server';
import { base64ByteLength, base64ToBytea, byteaToBase64, toCharacterSection } from '../../../../lib/characters/wire';
import { HYBRID_WRAPPED_BYTES, SYMMETRIC_WRAPPED_BYTES } from '../../../../lib/crypto/keyWrap';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { toCampaignKeyKind } from '../../../../types/database.types';
import type { CampaignContentGrant, CampaignGrant, CampaignKeyRecipient, CampaignKeyState } from '../../../../lib/campaign/keys';
import { errorCode } from '../../../../lib/api/errors';

/** A rotation carries every re-wrapped character and content grant (1181 bytes each for the DM key) */
const MAX_BODY_BYTES = 2_400_000;
const MAX_KEYS_PER_REQUEST = 50;
const MAX_REWRAPPED_GRANTS = 600;
const KEY_CHECK_BYTES = 32;
/** Earlier versions sent at once, the latest first */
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

/** `[{ grantId, wrappedKey }]` with wrapped keys of the expected size; null when malformed */
function parseRewrapped(value: unknown, grantBytes: number): { grantId: string; wrappedKey: string }[] | null {
  const list = value ?? [];
  if (!Array.isArray(list) || list.length > MAX_REWRAPPED_GRANTS) return null;
  const cleaned: { grantId: string; wrappedKey: string }[] = [];
  for (const entry of list as unknown[]) {
    const item = objectWith(entry, ['grantId', 'wrappedKey']);
    if (!item || typeof item.grantId !== 'string' || !UUID.test(item.grantId) || base64ByteLength(item.wrappedKey, grantBytes) !== grantBytes) return null;
    cleaned.push({ grantId: item.grantId, wrappedKey: item.wrappedKey as string });
  }
  return cleaned;
}

export const GET: APIRoute = async (context) => {
  const request = await keyRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale, campaignId } = request;

  const [{ data: campaign }, { data: member }] = await Promise.all([
    supabase.from('campaigns').select('id, campaign_key_version, dm_key_version, campaign_key_check, dm_key_check, dm_public_key_x25519, dm_public_key_mlkem, campaign_key_rotation_required, dm_key_rotation_required').eq('id', campaignId).maybeSingle(),
    supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
  ]);
  if (!campaign || !member) return fail('notFound', 404, locale);

  const role = toCampaignRole(member.role);
  if (context.url.searchParams.has('older')) {
    const { data: rows, error } = await supabase.from('campaign_keys').select('key_kind, key_version, wrapped_key').eq('campaign_id', campaignId).eq('user_id', userId).order('key_version', { ascending: false }).limit(OLDER_KEYS_MAX);
    if (error) {
      console.error('[campaign-keys] Older keys failed:', errorCode(error));
      return fail('loadFailed', 500, locale);
    }
    const current = { campaign: campaign.campaign_key_version, dm: campaign.dm_key_version };
    const older = (rows ?? []).flatMap((row) => {
      const kind = toCampaignKeyKind(row.key_kind);
      const wrappedKey = byteaToBase64(row.wrapped_key);
      return kind && wrappedKey && row.key_version < current[kind] && (kind === 'campaign' || isCampaignDm(role)) ? [{ keyKind: kind, keyVersion: row.key_version, wrappedKey }] : [];
    });
    return json({ success: true, older });
  }
  const [{ data: ownRows }, { data: recipientRows, error: recipientError }] = await Promise.all([
    supabase
      .from('campaign_keys')
      .select('key_kind, key_version, wrapped_key')
      .eq('campaign_id', campaignId)
      .eq('user_id', userId)
      .in('key_version', [campaign.campaign_key_version, campaign.dm_key_version]),
    supabase.rpc('campaign_key_recipients', { p_campaign_id: campaignId }),
  ]);
  if (recipientError) console.error('[campaign-keys] Recipients failed:', errorCode(recipientError));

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

  // DM roles that rotate a key need the campaign grants of the characters.
  const isDm = isCampaignDm(role);
  const rotation = { campaign: campaign.campaign_key_rotation_required, dm: campaign.dm_key_rotation_required };
  const grants: CampaignGrant[] = [];
  if (isDm && (rotation.campaign || rotation.dm)) {
    const kinds = [...(rotation.campaign ? ['campaign'] : []), ...(rotation.dm ? ['campaign_gm'] : [])];
    const { data: grantRows, error: grantError } = await supabase
      .from('character_key_grants')
      .select('id, character_id, section, key_version, recipient_kind, campaign_key_version, wrapped_key')
      .eq('recipient_id', campaignId)
      .in('recipient_kind', kinds)
      .limit(MAX_REWRAPPED_GRANTS * 2);
    if (grantError) console.error('[campaign-keys] Grants failed:', errorCode(grantError));
    for (const row of grantRows ?? []) {
      const section = toCharacterSection(row.section);
      const wrappedKey = byteaToBase64(row.wrapped_key);
      const keyKind = row.recipient_kind === 'campaign_gm' ? 'dm' : 'campaign';
      if (!section || !wrappedKey || row.campaign_key_version !== versions[keyKind]) continue;
      grants.push({
        id: row.id,
        characterId: row.character_id,
        section,
        keyVersion: row.key_version,
        recipientKind: row.recipient_kind === 'campaign_gm' ? 'campaign_gm' : 'campaign',
        wrappedKey,
      });
    }
  }

  // Content grants are re-wrapped in the same rotation.
  const contentGrants: CampaignContentGrant[] = [];
  if (isDm && (rotation.campaign || rotation.dm)) {
    const kinds = [...(rotation.campaign ? ['campaign'] : []), ...(rotation.dm ? ['campaign_gm'] : [])];
    const { data: grantRows, error: grantError } = await supabase
      .from('campaign_content_key_grants')
      .select('id, content_id, key_version, recipient_kind, campaign_key_version, wrapped_key')
      .eq('campaign_id', campaignId)
      .in('recipient_kind', kinds)
      .limit(MAX_REWRAPPED_GRANTS * 2);
    if (grantError) console.error('[campaign-keys] Content grants failed:', errorCode(grantError));
    for (const row of grantRows ?? []) {
      const wrappedKey = byteaToBase64(row.wrapped_key);
      const keyKind = row.recipient_kind === 'campaign_gm' ? 'dm' : 'campaign';
      if (!wrappedKey || row.campaign_key_version !== versions[keyKind]) continue;
      contentGrants.push({
        id: row.id,
        contentId: row.content_id,
        keyVersion: row.key_version,
        recipientKind: row.recipient_kind === 'campaign_gm' ? 'campaign_gm' : 'campaign',
        wrappedKey,
      });
    }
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
  return json({ success: true, state });
};

export const POST: APIRoute = async (context) => {
  const request = await keyRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  const body = await readJsonBody(context.request, MAX_BODY_BYTES);
  if (!body.ok) return fail(body.status === 413 ? 'tooLarge' : 'invalidRequest', body.status, locale);
  const input = objectWith(body.value, ['action', 'keyKind', 'fromVersion', 'keyCheck', 'wrappedKey', 'dmPublicKeys', 'rewrapped', 'rewrappedContent', 'keys']);
  if (!input) return fail('invalidRequest', 400, locale);

  if (input.action === 'rotate' && !('keys' in input)) {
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
    const grantBytes = keyKind === 'dm' ? HYBRID_WRAPPED_BYTES : SYMMETRIC_WRAPPED_BYTES;
    const cleaned = parseRewrapped(input.rewrapped, grantBytes);
    const cleanedContent = parseRewrapped(input.rewrappedContent, grantBytes);
    if (!cleaned || !cleanedContent) return fail('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('rotate_campaign_key', {
      p_campaign_id: campaignId,
      p_key_kind: keyKind,
      p_from_version: fromVersion as number,
      p_key_check: base64ToBytea(input.keyCheck as string),
      p_wrapped_key: base64ToBytea(input.wrappedKey),
      ...(keyKind === 'dm' ? { p_dm_public_key_x25519: x25519 as string, p_dm_public_key_mlkem: mlkem as string } : {}),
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

export const DELETE: APIRoute = async (context) => {
  const request = await keyRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale, campaignId } = request;

  const body = await readJsonObject(context.request, ['keyKind', 'keyVersion'], 1_000);
  if (!body.ok) return fail('invalidRequest', body.status, locale);
  const input = body.value;
  const keyKind = toCampaignKeyKind(input.keyKind);
  if (!keyKind || !isPositiveInt(input.keyVersion)) return fail('invalidRequest', 400, locale);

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
