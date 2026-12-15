/**
 * The running encounter of a campaign (phase P5d). Events are encrypted in
 * the browser (src/lib/encounters/client.ts); the server stores envelopes
 * and hands out numbers.
 *
 * GET   the running encounter (or null), its events the caller may read
 *       (RLS: DM-scope events for DM roles only) and who may do what:
 *       DM role ids and the owners of the campaign's player characters
 * POST  { action: 'start' }                        DM roles: start one
 *       { action: 'end', encounterId }             DM roles: end it
 *       { action: 'append', encounterId, scope, keyVersion, iv, ciphertext }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull, SEALED_BODY_BYTES } from '../../../../lib/http';
import { objectWith } from '../../../../lib/validate';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { isCampaignDm } from '../../../../lib/rbac';
import type { EncounterEnvelope, RunningEncounter } from '../../../../lib/encounters/client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Encounters the log names at most */
const TITLES_MAX = 200;

export const GET: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;

  // ?titles=1: the start event of the latest encounters, so the log can name them
  if (context.url.searchParams.has('titles')) {
    const { data: rows, error: listError } = await supabase.from('campaign_encounters').select('id').eq('campaign_id', campaignId).order('started_at', { ascending: false }).limit(TITLES_MAX);
    if (listError) {
      console.error('[encounters] Loading the list failed:', listError.code);
      return contentError('loadFailed', 500, locale);
    }
    const ids = (rows ?? []).map((row) => row.id);
    if (ids.length === 0) return json({ success: true, starts: [] });
    const { data: starts, error: startError } = await supabase
      .from('campaign_encounter_events')
      .select('encounter_id, key_version, iv, ciphertext')
      .in('encounter_id', ids)
      .eq('seq', 1)
      .eq('scope', 'all');
    if (startError) {
      console.error('[encounters] Loading start events failed:', startError.code);
      return contentError('loadFailed', 500, locale);
    }
    return json({ success: true, starts: (starts ?? []).map((row) => ({ encounterId: row.encounter_id, keyVersion: row.key_version, iv: row.iv, ciphertext: row.ciphertext })) });
  }

  const [{ data: encounter, error }, { data: members }, { data: characters }] = await Promise.all([
    supabase.from('campaign_encounters').select('id, started_at, started_by').eq('campaign_id', campaignId).eq('status', 'running').maybeSingle(),
    supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId),
    supabase.from('characters').select('id, owner_id').eq('campaign_id', campaignId).eq('kind', 'pc'),
  ]);
  if (error) {
    console.error('[encounters] Loading failed:', error.code);
    return contentError('loadFailed', 500, locale);
  }
  if (!members || members.length === 0) return contentError('notFound', 404, locale);

  let events: EncounterEnvelope[] = [];
  if (encounter) {
    const { data, error: eventsError } = await supabase
      .from('campaign_encounter_events')
      .select('seq, author_id, scope, key_version, iv, ciphertext, created_at')
      .eq('encounter_id', encounter.id)
      .order('seq');
    if (eventsError) {
      console.error('[encounters] Loading events failed:', eventsError.code);
      return contentError('loadFailed', 500, locale);
    }
    events = (data ?? []).flatMap((row) =>
      row.scope === 'all' || row.scope === 'gm'
        ? [{ seq: row.seq, authorId: row.author_id, scope: row.scope, keyVersion: row.key_version, iv: row.iv, ciphertext: row.ciphertext, createdAt: row.created_at }]
        : [],
    );
  }

  const running: RunningEncounter | null = encounter ? { id: encounter.id, startedAt: encounter.started_at, startedBy: encounter.started_by } : null;
  return json({
    success: true,
    encounter: running,
    events,
    dmIds: members.filter((member) => {
      const role = toCampaignRole(member.role);
      return role !== null && isCampaignDm(role);
    }).map((member) => member.user_id),
    owners: Object.fromEntries((characters ?? []).map((row) => [row.id, row.owner_id])),
  });
};

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = objectWith(await readJsonOrNull(context.request, SEALED_BODY_BYTES), ['action', 'encounterId', 'scope', 'keyVersion', 'iv', 'ciphertext']);
  if (!body) return contentError('invalidRequest', 400, locale);

  if (body.action === 'start') {
    const { data, error } = await supabase.rpc('start_encounter', { p_campaign_id: campaignId });
    if (error) return error.details === 'encounter_running' ? contentError('encounterRunning', 409, locale) : contentWriteError(error, locale);
    return json({ success: true, id: data });
  }

  const encounterId = body.encounterId;
  if (typeof encounterId !== 'string' || !UUID.test(encounterId)) return contentError('invalidRequest', 400, locale);
  // The encounter must belong to the campaign of the URL
  const { data: owner } = await supabase.from('campaign_encounters').select('campaign_id').eq('id', encounterId).maybeSingle();
  if (!owner || owner.campaign_id !== campaignId) return contentError('notFound', 404, locale);

  if (body.action === 'end') {
    const { error } = await supabase.rpc('end_encounter', { p_encounter_id: encounterId });
    if (error) return contentWriteError(error, locale);
    return json({ success: true });
  }

  if (body.action === 'append') {
    const { scope, keyVersion, iv, ciphertext } = body;
    if ((scope !== 'all' && scope !== 'gm') || !Number.isInteger(keyVersion) || (keyVersion as number) < 1) return contentError('invalidRequest', 400, locale);
    if (typeof iv !== 'string' || typeof ciphertext !== 'string' || !BASE64.test(iv) || !BASE64.test(ciphertext)) return contentError('invalidRequest', 400, locale);
    const { data, error } = await supabase.rpc('append_encounter_event', {
      p_encounter_id: encounterId,
      p_scope: scope,
      p_key_version: keyVersion as number,
      p_iv: iv,
      p_ciphertext: ciphertext,
    });
    if (error) return contentWriteError(error, locale);
    const row = data?.[0];
    return json({ success: true, seq: row?.seq ?? null, createdAt: row?.created_at ?? null });
  }

  return contentError('invalidRequest', 400, locale);
};
