/**
 * Copies of fight events for members who joined after a key change
 * (20261226130000_encounter_event_copies.sql): the browser of a DM role seals
 * older events again under the current key; the events themselves stay.
 *
 * GET   ?encounter=<id>&known=<id>  every copy the caller may read (RLS);
 *                        `known` is the `latest` of an earlier answer: without
 *                        a newer copy `copies` is null
 *       ?old=1&fight=<id>&after=<seq>  DM roles: events that still lack a copy
 *                        under the current key, after that place
 *       ?check=1&after=<id>  copies other DM roles made, after that one, each
 *                        beside its event, so they can be compared (DM roles); `settled`
 *                        once no copy with a lower id can follow
 * POST  { encounterId, scope, keyVersion, copies: [{ seq, iv, ciphertext }] }
 *       DM roles: stores copies, all or none; iv and ciphertext null say that
 *       the event can't be opened
 */
import type { APIRoute } from 'astro';
import { json, readJsonObject, SEALED_BODY_BYTES } from '../../../../lib/http';
import { allPages } from '../../../../lib/api/paging';
import { logApiError } from '../../../../lib/api/errors';
import { base64ByteLength } from '../../../../lib/characters/wire';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { CHECKS_PER_REQUEST, COPIES_PER_REQUEST, COPY_BYTES_MAX } from '../../../../lib/encounters/copyLimits';
import { isCampaignDm } from '../../../../lib/rbac';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { isInt, isUuid, objectWith } from '../../../../lib/validate';

const SEQ_MAX = 1_000_000;
/** Longer than storing copies takes */
const SETTLED_MS = 60_000;

interface Copy {
  seq: number;
  iv: string | null;
  ciphertext: string | null;
}

function parseCopy(value: unknown): Copy | null {
  const raw = objectWith(value, ['seq', 'iv', 'ciphertext']);
  if (!raw || !isInt(raw.seq, 1, SEQ_MAX)) return null;
  const { seq, iv, ciphertext } = raw;
  if (iv === null && ciphertext === null) return { seq, iv, ciphertext };
  if (typeof iv !== 'string' || typeof ciphertext !== 'string') return null;
  const size = base64ByteLength(ciphertext, COPY_BYTES_MAX);
  return base64ByteLength(iv, 12) === 12 && size !== null && size >= 17 && size <= COPY_BYTES_MAX ? { seq, iv, ciphertext } : null;
}

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, userId, locale, campaignId } = request;
  const params = context.url.searchParams;

  if (params.has('old')) {
    const fight = params.get('fight');
    const after = params.get('after');
    if ((fight === null) !== (after === null)) return contentError('invalidRequest', 400, locale);
    if (fight !== null && (!isUuid(fight) || after === null || !/^\d{1,7}$/.test(after))) return contentError('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('old_encounter_events', {
      p_campaign_id: campaignId,
      p_limit: COPIES_PER_REQUEST,
      ...(fight !== null ? { p_after_encounter: fight, p_after_seq: Number(after) } : {}),
    });
    if (error) {
      logApiError('encounters', 'Loading events without a copy failed', error);
      return contentError('loadFailed', 500, locale);
    }
    return json({
      success: true,
      events: data.map((row) => ({ encounterId: row.encounter_id, seq: row.seq, scope: row.scope, keyVersion: row.key_version, currentVersion: row.current_version, iv: row.iv, ciphertext: row.ciphertext })),
    });
  }

  if (params.has('check')) {
    const after = params.get('after');
    if (after !== null && !isUuid(after)) return contentError('invalidRequest', 400, locale);
    const { data: member, error: memberError } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
    if (memberError) {
      logApiError('encounters', 'Checking the role before comparing copies failed', memberError);
      return contentError('loadFailed', 500, locale);
    }
    if (!isCampaignDm(toCampaignRole(member?.role))) return contentError('forbidden', 403, locale);
    let query = supabase
      .from('campaign_encounter_event_copies')
      .select('id, encounter_id, key_version, iv, ciphertext, created_at, author:profiles(display_name, username), event:campaign_encounter_events!inner(seq, scope, key_version, iv, ciphertext)')
      .eq('campaign_id', campaignId)
      .or(`author_id.is.null,author_id.neq.${userId}`)
      .not('ciphertext', 'is', null)
      .order('id')
      .limit(CHECKS_PER_REQUEST);
    if (after !== null) query = query.gt('id', after);
    const { data, error } = await query;
    if (error) {
      logApiError('encounters', 'Loading copies to compare failed', error);
      return contentError('loadFailed', 500, locale);
    }
    const settled = Date.now() - SETTLED_MS;
    return json({
      success: true,
      checks: data.map((row) => ({
        id: row.id,
        encounterId: row.encounter_id,
        seq: row.event.seq,
        scope: row.event.scope,
        author: row.author ? row.author.display_name || row.author.username : null,
        settled: Date.parse(row.created_at) < settled,
        copy: { keyVersion: row.key_version, iv: row.iv, ciphertext: row.ciphertext },
        event: { keyVersion: row.event.key_version, iv: row.event.iv, ciphertext: row.event.ciphertext },
      })),
    });
  }

  const encounterId = params.get('encounter');
  const known = params.get('known');
  if (!isUuid(encounterId) || (known !== null && !isUuid(known))) return contentError('invalidRequest', 400, locale);
  // Ids go up with the time, so a newer copy always has the highest one
  const { data: newest, error: newestError } = await supabase
    .from('campaign_encounter_event_copies')
    .select('id')
    .eq('encounter_id', encounterId)
    .eq('campaign_id', campaignId)
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (newestError) {
    logApiError('encounters', 'Looking for copies failed', newestError);
    return contentError('loadFailed', 500, locale);
  }
  const latest = newest?.id ?? null;
  if (latest === null || latest === known) return json({ success: true, latest, copies: latest === null ? [] : null });
  const rows = await allPages('encounters', (from, to) =>
    supabase
      .from('campaign_encounter_event_copies')
      .select('key_version, iv, ciphertext, event:campaign_encounter_events!inner(seq)')
      .eq('encounter_id', encounterId)
      .eq('campaign_id', campaignId)
      .order('id')
      .range(from, to),
  );
  if (!rows) return contentError('loadFailed', 500, locale);
  return json({ success: true, latest, copies: rows.map((row) => ({ seq: row.event.seq, keyVersion: row.key_version, iv: row.iv, ciphertext: row.ciphertext })) });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonObject(context.request, ['encounterId', 'scope', 'keyVersion', 'copies'], SEALED_BODY_BYTES);
  if (!body.ok) return contentError('invalidRequest', body.status, locale);
  const { encounterId, scope, keyVersion, copies } = body.value;
  if (!isUuid(encounterId) || (scope !== 'all' && scope !== 'gm') || !isInt(keyVersion, 1, SEQ_MAX)) return contentError('invalidRequest', 400, locale);
  if (!Array.isArray(copies) || copies.length === 0 || copies.length > COPIES_PER_REQUEST) return contentError('invalidRequest', 400, locale);
  const parsed = copies.map(parseCopy).filter((copy) => copy !== null);
  if (parsed.length !== copies.length) return contentError('invalidRequest', 400, locale);
  // The encounter must belong to the campaign of the URL
  const { data: fight, error: fightError } = await supabase.from('campaign_encounters').select('id').eq('id', encounterId).eq('campaign_id', campaignId).maybeSingle();
  if (fightError) return contentWriteError(fightError, locale);
  if (!fight) return contentError('notFound', 404, locale);
  const { data, error } = await supabase.rpc('copy_encounter_events', {
    p_encounter_id: encounterId,
    p_scope: scope,
    p_key_version: keyVersion,
    p_copies: parsed.map(({ seq, iv, ciphertext }) => ({ seq, iv, ciphertext })),
  });
  if (error) return contentWriteError(error, locale);
  return json({ success: true, stored: data });
};
