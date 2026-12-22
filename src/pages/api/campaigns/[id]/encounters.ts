/**
 * The running encounter of a campaign (phase P5d). Events are encrypted in
 * the browser (src/lib/encounters/client.ts); the server stores envelopes
 * and hands out numbers.
 *
 * GET   the running encounter (or null), its events the caller may read
 *       (RLS: DM-scope events for DM roles only) and who may do what:
 *       DM role ids and the owners of the campaign's player characters.
 *       Without a running one, the encounter that ended last (within
 *       ENDED_SHOWN_HOURS) and its events, for the end screen (plan G7).
 *       Always with the list of paused encounters (`paused`) and the pauses
 *       of the encounter whose events are sent (`pauses`; plan 20261221/02,
 *       phase 4)
 *       ?encounter=<id>  that ended or paused encounter instead, with the
 *                        events still stored (fight reports written
 *                        afterwards, S1b; hit points of a paused fight)
 *       ?history=1       the ended encounters the campaign keeps (module
 *                        option `history`): ids, start and end (S1b)
 * POST  { action: 'start' }                        DM roles: start one
 *       { action: 'pause', encounterId }           DM roles: pause it
 *       { action: 'resume', encounterId }          DM roles: go on with a paused one
 *       { action: 'end', encounterId }             DM roles: end a running or paused one
 *       { action: 'append', encounterId, scope, keyVersion, iv, ciphertext }
 */
import type { APIRoute } from 'astro';
import { json, readJsonOrNull, SEALED_BODY_BYTES } from '../../../../lib/http';
import { objectWith } from '../../../../lib/validate';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { isCampaignDm } from '../../../../lib/rbac';
import { parseEncounterSettings } from '../../../../lib/encounters/settings';
import { allPages } from '../../../../lib/api/paging';
import { isObject, isUuid } from '../../../../lib/validate';
import type { EncounterEnvelope, EndedEncounter, PausedEncounter, PauseWire, RunningEncounter } from '../../../../lib/encounters/client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Encounters the log names at most */
const TITLES_MAX = 200;

/** Ended encounters the history lists at most */
const HISTORY_MAX = 500;

/** Character ids and their owners as a pause stored them */
const ownersOf = (value: unknown): Record<string, string> =>
  isObject(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => isUuid(entry[0]) && typeof entry[1] === 'string' && isUuid(entry[1]))) : {};

/** How long the end screen of the last encounter stays available */
const ENDED_SHOWN_HOURS = 12;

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

  // ?history=1: the ended encounters, newest first; their reports are campaign content (S1b)
  // Only as many as the campaign keeps: the database removes the rest (prune_encounter_reports)
  if (context.url.searchParams.has('history')) {
    const { data: campaign, error: settingsError } = await supabase.from('campaigns').select('module_settings').eq('id', campaignId).maybeSingle();
    if (settingsError || !campaign) {
      if (settingsError) console.error('[encounters] Loading the history settings failed:', settingsError.code);
      return contentError(settingsError ? 'loadFailed' : 'notFound', settingsError ? 500 : 404, locale);
    }
    const keep = parseEncounterSettings(campaign.module_settings).history;
    if (keep === 0) return json({ success: true, fights: [] });
    const { data: rows, error: historyError } = await supabase
      .from('campaign_encounters')
      .select('id, started_at, ended_at')
      .eq('campaign_id', campaignId)
      .eq('status', 'ended')
      .order('ended_at', { ascending: false })
      .limit(keep === 'all' ? HISTORY_MAX : Math.min(keep, HISTORY_MAX));
    if (historyError) {
      console.error('[encounters] Loading the history failed:', historyError.code);
      return contentError('loadFailed', 500, locale);
    }
    return json({ success: true, fights: (rows ?? []).flatMap((row) => (row.ended_at ? [{ id: row.id, startedAt: row.started_at, endedAt: row.ended_at }] : [])) });
  }

  const wanted = context.url.searchParams.get('encounter');
  if (wanted !== null && !UUID.test(wanted)) return contentError('invalidRequest', 400, locale);

  const [{ data: encounter, error }, { data: pausedRows, error: pausedError }, { data: members }, { data: characters }] = await Promise.all([
    supabase.from('campaign_encounters').select('id, started_at, started_by').eq('campaign_id', campaignId).eq('status', 'running').maybeSingle(),
    supabase.from('campaign_encounters').select('id, started_at, paused_at').eq('campaign_id', campaignId).eq('status', 'paused').order('paused_at', { ascending: false }),
    supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId),
    supabase.from('characters').select('id, owner_id').eq('campaign_id', campaignId).eq('kind', 'pc'),
  ]);
  if (error || pausedError) {
    console.error('[encounters] Loading failed:', (error ?? pausedError)?.code);
    return contentError('loadFailed', 500, locale);
  }
  if (!members || members.length === 0) return contentError('notFound', 404, locale);

  const paused: PausedEncounter[] = (pausedRows ?? []).flatMap((row) => (row.paused_at ? [{ id: row.id, startedAt: row.started_at, pausedAt: row.paused_at }] : []));
  const wantedPaused = wanted !== null && paused.some((item) => item.id === wanted);

  let ended: EndedEncounter | null = null;
  if ((!encounter || wanted) && !wantedPaused) {
    const since = new Date(Date.now() - ENDED_SHOWN_HOURS * 3_600_000).toISOString();
    const query = supabase.from('campaign_encounters').select('id, started_at, started_by, ended_at').eq('campaign_id', campaignId).eq('status', 'ended');
    const { data: last, error: endedError } = await (wanted ? query.eq('id', wanted) : query.gte('ended_at', since).order('ended_at', { ascending: false }).limit(1)).maybeSingle();
    if (endedError) {
      console.error('[encounters] Loading the last encounter failed:', endedError.code);
      return contentError('loadFailed', 500, locale);
    }
    if (last?.ended_at) ended = { id: last.id, startedAt: last.started_at, startedBy: last.started_by, endedAt: last.ended_at };
  }

  let events: EncounterEnvelope[] = [];
  let pauses: PauseWire[] = [];
  if (wanted && !ended && !wantedPaused) return contentError('notFound', 404, locale);
  const shown = wanted ?? encounter?.id ?? ended?.id;
  if (shown) {
    // A fight over several evenings has more events than one page of rows
    const [data, { data: pauseRows, error: pausesError }] = await Promise.all([
      allPages('encounters', (from, to) =>
        supabase.from('campaign_encounter_events').select('seq, author_id, scope, key_version, iv, ciphertext, created_at').eq('encounter_id', shown).order('seq').range(from, to),
      ),
      supabase.from('campaign_encounter_pauses').select('seq, paused_at, resumed_at, dm_ids, owners').eq('encounter_id', shown).order('seq'),
    ]);
    if (!data || pausesError) {
      if (pausesError) console.error('[encounters] Loading pauses failed:', pausesError.code);
      return contentError('loadFailed', 500, locale);
    }
    pauses = (pauseRows ?? []).map((row) => ({ seq: row.seq, pausedAt: row.paused_at, resumedAt: row.resumed_at, dmIds: row.dm_ids, owners: ownersOf(row.owners) }));
    events = data.flatMap((row) =>
      row.scope === 'all' || row.scope === 'gm'
        ? [{ seq: row.seq, authorId: row.author_id, scope: row.scope, keyVersion: row.key_version, iv: row.iv, ciphertext: row.ciphertext, createdAt: row.created_at }]
        : [],
    );
  }

  const running: RunningEncounter | null = encounter && !wanted ? { id: encounter.id, startedAt: encounter.started_at, startedBy: encounter.started_by } : null;
  return json({
    success: true,
    encounter: running,
    ended,
    paused,
    pauses,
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
    if (error) return contentWriteError(error, locale);
    return json({ success: true, id: data });
  }

  const encounterId = body.encounterId;
  if (typeof encounterId !== 'string' || !UUID.test(encounterId)) return contentError('invalidRequest', 400, locale);
  // The encounter must belong to the campaign of the URL
  const { data: owner } = await supabase.from('campaign_encounters').select('campaign_id').eq('id', encounterId).maybeSingle();
  if (!owner || owner.campaign_id !== campaignId) return contentError('notFound', 404, locale);

  if (body.action === 'end' || body.action === 'pause' || body.action === 'resume') {
    const { error } = await supabase.rpc(`${body.action}_encounter` as const, { p_encounter_id: encounterId });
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
