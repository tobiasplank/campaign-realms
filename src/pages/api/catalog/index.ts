/**
 * The caller's encrypted catalog index (plan section 7.6, phase 11b).
 *
 * GET  the sealed index, or null before the first save.
 * PUT  stores a new revision: revision 1 creates the row, any later one
 *      replaces revision - 1 (409 when someone saved in between).
 *
 * The server never sees the index in plaintext; it checks sizes only.
 */
import type { APIRoute } from 'astro';
import { resolveLocale, translate } from '../../../i18n';
import { json, readJsonObject } from '../../../lib/http';
import { createSupabaseServerClient } from '../../../lib/supabase';
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../../../lib/characters/wire';
import { CIPHERTEXT_TIERS } from '../../../lib/crypto/padding';
import { HYBRID_WRAPPED_BYTES } from '../../../lib/crypto/keyWrap';
import { parseQuotaError } from '../../../lib/storage/quota';
import { limitErrorResponse } from '../../../lib/storage/media';

const MAX_BODY_BYTES = 400_000;

export const GET: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'catalog.errors.signInRequired') }, 401);

  const { data, error } = await supabase.from('user_catalog_index').select('revision, wrapped_key, iv, ciphertext').eq('user_id', user.id).maybeSingle();
  if (error) {
    console.error('[catalog] Loading the index failed:', error.code);
    return json({ success: false, error: translate(locale, 'catalog.errors.loadFailed') }, 500);
  }
  if (!data) return json({ success: true, index: null });
  const wrappedKey = byteaToBase64(data.wrapped_key);
  const iv = byteaToBase64(data.iv);
  const ciphertext = byteaToBase64(data.ciphertext);
  // A damaged row is treated as missing: the client rebuilds the index
  if (!wrappedKey || !iv || !ciphertext) return json({ success: true, index: null, damagedRevision: data.revision });
  return json({ success: true, index: { revision: data.revision, wrappedKey, iv, ciphertext } });
};

export const PUT: APIRoute = async (context) => {
  const locale = context.locals.locale || resolveLocale(context);
  const fail = (key: string, status: number) => json({ success: false, error: translate(locale, `catalog.errors.${key}`) }, status);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail('signInRequired', 401);

  const body = await readJsonObject(context.request, ['revision', 'wrappedKey', 'iv', 'ciphertext'], MAX_BODY_BYTES);
  if (!body.ok) return fail('invalidRequest', body.status);
  const input = body.value;
  const revision = input.revision;
  if (
    typeof revision !== 'number' ||
    !Number.isInteger(revision) ||
    revision < 1 ||
    base64ByteLength(input.wrappedKey, HYBRID_WRAPPED_BYTES) !== HYBRID_WRAPPED_BYTES ||
    base64ByteLength(input.iv, 12) !== 12 ||
    !(CIPHERTEXT_TIERS as readonly number[]).includes(base64ByteLength(input.ciphertext, CIPHERTEXT_TIERS[CIPHERTEXT_TIERS.length - 1]) ?? -1)
  ) {
    return fail('invalidRequest', 400);
  }
  const row = {
    wrapped_key: base64ToBytea(input.wrappedKey as string),
    iv: base64ToBytea(input.iv as string),
    ciphertext: base64ToBytea(input.ciphertext as string),
  };

  const { error, count } =
    revision === 1
      ? await supabase.from('user_catalog_index').insert({ user_id: user.id, revision: 1, ...row }, { count: 'exact' })
      : await supabase
          .from('user_catalog_index')
          .update({ revision, ...row }, { count: 'exact' })
          .eq('user_id', user.id)
          .eq('revision', revision - 1);
  if (error) {
    if (error.code === '23505' || error.code === '40001') return fail('conflict', 409);
    if (parseQuotaError(error)) return fail('quotaExceeded', 413);
    const limit = limitErrorResponse(error, locale);
    if (limit) return limit;
    console.error('[catalog] Saving the index failed:', error.code);
    return fail('saveFailed', 500);
  }
  if (count === 0) return fail('conflict', 409);
  return json({ success: true, revision });
};
