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
 *       phase 4). For DM roles with the latest distribution of the loot of
 *       the ended one (`loot`; null while nothing was handed out), or the
 *       time a DM role skipped it (`lootSkipped`; null otherwise)
 *       ?encounter=<id>  that ended or paused encounter instead, with the
 *                        events still stored (fight reports written
 *                        afterwards, S1b; hit points of a paused fight)
 *                        Always with the ended encounters the caller's own
 *                        characters haven't taken over yet (`unbooked`; phase 3)
 *       ?known=<id>&after=<seq>  the page holds that encounter's events up to
 *                        this number: only later ones are sent, when it is
 *                        the encounter shown (`after` in the answer says so,
 *                        0 when all are sent)
 *       ?history=1       the ended encounters the campaign keeps (module
 *                        option `history`): ids, start and end (S1b); for DM
 *                        roles also those the clean-up keeps because somebody
 *                        hasn't taken over the result (`unconfirmed`), and
 *                        when the loot was handed out or skipped (`loot`)
 *       ?bookings=<id>   DM roles: who took over the result of that encounter,
 *                        and when their play states were stored last (`stored`)
 * POST  { action: 'start', characterIds }          DM roles: start one with these player characters
 *       { action: 'register', encounterId, characterIds }  DM roles: characters about to join
 *       { action: 'pause', encounterId }           DM roles: pause it
 *       { action: 'resume', encounterId }          DM roles: go on with a paused one
 *       { action: 'end', encounterId }             DM roles: end a running or paused one
 *       { action: 'discard', encounterId }         DM roles: removes the encounter they just started, when its first events failed;
 *                                                  refused once another member has sent something to it
 *       { action: 'skipLoot', encounterId }        DM roles: nobody hands out the loot of this ended one; refused once it was
 *       { action: 'append', encounterId, scope, keyVersion, iv, ciphertext }
 *       { action: 'confirm', encounterId, characterId, seq }  the owner: the stored play state contains the ended fight
 *       { action: 'handover', encounterId, characterId, requestId, keyVersion, iv, ciphertext }
 *                                                  DM roles: the values after the fight as a sealed play request
 * DELETE { encounterId, force? }                   DM roles: removes an ended encounter with its report;
 *                                                  `deleted: false` while confirmations are missing
 */
import type { APIRoute } from 'astro';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Locale } from '../../../../i18n';
import type { Database } from '../../../../types/database.types';
import { json, readJsonObject, readJsonOrNull, SEALED_BODY_BYTES } from '../../../../lib/http';
import { logApiError } from '../../../../lib/api/errors';
import { base64ByteLength, base64ToBytea } from '../../../../lib/characters/wire';
import { contentError, contentRequest, contentWriteError } from '../../../../lib/campaignContent/server';
import { toCampaignRole } from '../../../../lib/campaign/roles';
import { isCampaignDm } from '../../../../lib/rbac';
import { createSupabaseServiceClient } from '../../../../lib/supabase';
import { parseEncounterSettings } from '../../../../lib/encounters/settings';
import { allPages } from '../../../../lib/api/paging';
import { isInt, isObject, isUuid, objectWith } from '../../../../lib/validate';
import type { EncounterEnvelope, EndedEncounter, LootHandedOut, PausedEncounter, PauseWire, RunningEncounter, UnbookedEncounter } from '../../../../lib/encounters/client';
import type { BookingState } from '../../../../lib/encounters/pastFights';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Encounters the log names at most */
const TITLES_MAX = 200;

/** Ended encounters the history lists at most */
const HISTORY_MAX = 500;

/** Player characters one start or join may name (COMBATANTS_MAX) */
const CHARACTERS_MAX = 60;

const isCharacterList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= CHARACTERS_MAX && value.every(isUuid);

/** Character ids and their owners as a pause stored them */
const ownersOf = (value: unknown): Record<string, string> =>
  isObject(value) ? Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => isUuid(entry[0]) && typeof entry[1] === 'string' && isUuid(entry[1]))) : {};

/** Unconfirmed fights listed beside the kept ones, at most */
const UNCONFIRMED_MAX = 100;

const SEQ_MAX = 1_000_000;
/** Size limit of a sealed play request (character_play_requests) */
const REQUEST_BYTES_MAX = 16_384;

/** How long a start may take until its encounter can't be discarded any more */
const DISCARD_MINUTES = 10;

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
    const ended = () => supabase.from('campaign_encounters').select('id, started_at, ended_at, tracks_bookings').eq('campaign_id', campaignId).eq('status', 'ended').order('ended_at', { ascending: false });
    const none = { data: [], error: null };
    // Fights the clean-up keeps for a missing confirmation stay in reach of the DM roles, who can hand the values over
    const { data: waiting, error: waitingError } = await supabase.rpc('unconfirmed_encounters', { p_campaign_id: campaignId });
    const unconfirmed = (waiting ?? []).slice(0, UNCONFIRMED_MAX);
    const [{ data: rows, error: historyError }, { data: extra, error: extraError }, handled] = await Promise.all([
      keep === 0 ? none : ended().limit(keep === 'all' ? HISTORY_MAX : Math.min(keep, HISTORY_MAX)),
      unconfirmed.length === 0 ? none : ended().in('id', unconfirmed),
      // RLS shows the rows to DM roles only
      allPages('encounters', (from, to) => supabase.from('campaign_encounter_loot').select('encounter_id, distributed_at, skipped').eq('campaign_id', campaignId).order('encounter_id').range(from, to)),
    ]);
    const historyFailed = waitingError ?? historyError ?? extraError;
    if (historyFailed || !handled) {
      if (historyFailed) console.error('[encounters] Loading the history failed:', historyFailed.code);
      return contentError('loadFailed', 500, locale);
    }
    const listed = new Map([...(rows ?? []), ...(extra ?? [])].flatMap((row) => (row.ended_at ? [[row.id, { id: row.id, startedAt: row.started_at, endedAt: row.ended_at, tracked: row.tracks_bookings }] as const] : [])));
    return json({ success: true, fights: [...listed.values()].sort((a, b) => b.endedAt.localeCompare(a.endedAt)), unconfirmed, loot: handled.map((row) => ({ id: row.encounter_id, at: row.distributed_at, skipped: row.skipped })) });
  }

  // ?bookings=<id>: which characters took over the result (phase 3); RLS shows the rows to DM roles
  const asked = context.url.searchParams.get('bookings');
  if (asked !== null) {
    if (!UUID.test(asked)) return contentError('invalidRequest', 400, locale);
    const [{ data: fight, error: fightError }, { data: rows, error: rowsError }, { data: present, error: presentError }] = await Promise.all([
      supabase.from('campaign_encounters').select('last_seq, tracks_bookings').eq('id', asked).eq('campaign_id', campaignId).eq('status', 'ended').maybeSingle(),
      supabase.from('campaign_encounter_bookings').select('character_id, booked_seq, handed_over_at, request_id').eq('encounter_id', asked),
      supabase.from('characters').select('id').eq('campaign_id', campaignId).eq('kind', 'pc'),
    ]);
    const bookingsFailed = fightError ?? rowsError ?? presentError;
    if (bookingsFailed) {
      console.error('[encounters] Loading the confirmations failed:', bookingsFailed.code);
      return contentError('loadFailed', 500, locale);
    }
    if (!fight) return contentError('notFound', 404, locale);
    const here = new Set((present ?? []).map((row) => row.id));
    const counted = (rows ?? []).filter((row) => here.has(row.character_id));
    const { data: sheets, error: sheetsError } = await supabase.from('character_sections').select('character_id, updated_at').eq('section', 'state').in('character_id', counted.map((row) => row.character_id));
    if (sheetsError) {
      logApiError('encounters', 'Loading when sheets were stored failed', sheetsError);
      return contentError('loadFailed', 500, locale);
    }
    const stateOf = (row: { booked_seq: number; handed_over_at: string | null; request_id: string | null }): BookingState =>
      row.booked_seq >= fight.last_seq ? 'booked' : row.handed_over_at === null ? 'missing' : row.request_id === null ? 'applied' : 'waiting';
    return json({
      success: true,
      tracked: fight.tracks_bookings,
      lastSeq: fight.last_seq,
      // Characters that left the campaign don't count
      bookings: counted.map((row) => ({ characterId: row.character_id, state: stateOf(row) })),
      stored: sheets.map((row) => ({ characterId: row.character_id, at: row.updated_at })),
    });
  }

  const wanted = context.url.searchParams.get('encounter');
  if (wanted !== null && !UUID.test(wanted)) return contentError('invalidRequest', 400, locale);
  const known = context.url.searchParams.get('known');
  const knownAfter = context.url.searchParams.get('after');
  if ((known === null) !== (knownAfter === null)) return contentError('invalidRequest', 400, locale);
  if (known !== null && knownAfter !== null && (!UUID.test(known) || !/^\d{1,7}$/.test(knownAfter) || !isInt(Number(knownAfter), 0, SEQ_MAX))) return contentError('invalidRequest', 400, locale);

  // A fight that pauses, goes on or ends meanwhile has to stand in one of the lists, otherwise the owner's browser takes
  // it for gone: running and paused ones are one query, and the ended ones are read after it
  const fights = async () => {
    const open = await supabase.from('campaign_encounters').select('id, status, started_at, started_by, paused_at').eq('campaign_id', campaignId).in('status', ['running', 'paused']).order('paused_at', { ascending: false });
    return [open, await supabase.rpc('unbooked_encounters', { p_campaign_id: campaignId })] as const;
  };
  const [[{ data: open, error }, { data: unbookedRows, error: unbookedError }], { data: members, error: membersError }, { data: characters, error: charactersError }] = await Promise.all([
    fights(),
    supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId),
    supabase.from('characters').select('id, owner_id').eq('campaign_id', campaignId).eq('kind', 'pc'),
  ]);
  const failed = error ?? membersError ?? charactersError ?? unbookedError;
  if (failed) {
    console.error('[encounters] Loading failed:', failed.code);
    return contentError('loadFailed', 500, locale);
  }
  if (!members || members.length === 0) return contentError('notFound', 404, locale);

  const encounter = open?.find((row) => row.status === 'running');
  const paused: PausedEncounter[] = (open ?? []).flatMap((row) => (row.status === 'paused' && row.paused_at ? [{ id: row.id, startedAt: row.started_at, pausedAt: row.paused_at }] : []));
  const unbooked: UnbookedEncounter[] = (unbookedRows ?? []).map((row) => ({ id: row.encounter_id, characterId: row.character_id, startedAt: row.started_at, endedAt: row.ended_at, lastSeq: row.last_seq }));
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

  // RLS shows the row to DM roles only
  let loot: LootHandedOut | null = null;
  // Apart from `loot`, which open pages of the release before read strictly: to them skipped loot is still to be handed out
  let lootSkipped: string | null = null;
  if (ended) {
    const { data: handed, error: lootError } = await supabase.from('campaign_encounter_loot').select('distribution_id, distributed_at, skipped').eq('encounter_id', ended.id).maybeSingle();
    if (lootError) {
      console.error('[encounters] Loading the distribution failed:', lootError.code);
      return contentError('loadFailed', 500, locale);
    }
    if (handed?.skipped) lootSkipped = handed.distributed_at;
    else if (handed) loot = { distributionId: handed.distribution_id, at: handed.distributed_at };
  }

  let events: EncounterEnvelope[] = [];
  let pauses: PauseWire[] = [];
  if (wanted && !ended && !wantedPaused) return contentError('notFound', 404, locale);
  const shown = wanted ?? encounter?.id ?? ended?.id;
  const after = shown && shown === known ? Number(knownAfter) : 0;
  if (shown) {
    // A fight over several evenings has more events than one page of rows
    const [data, { data: pauseRows, error: pausesError }] = await Promise.all([
      allPages('encounters', (from, to) =>
        supabase.from('campaign_encounter_events').select('seq, author_id, former_author, scope, key_version, iv, ciphertext, created_at').eq('encounter_id', shown).gt('seq', after).order('seq').range(from, to),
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
        ? [{ seq: row.seq, authorId: row.author_id ?? row.former_author, scope: row.scope, keyVersion: row.key_version, iv: row.iv, ciphertext: row.ciphertext, createdAt: row.created_at }]
        : [],
    );
  }

  const running: RunningEncounter | null = encounter && !wanted ? { id: encounter.id, startedAt: encounter.started_at, startedBy: encounter.started_by } : null;
  return json({
    success: true,
    encounter: running,
    ended,
    loot,
    lootSkipped,
    paused,
    unbooked,
    pauses,
    after,
    events,
    dmIds: members.filter((member) => {
      const role = toCampaignRole(member.role);
      return role !== null && isCampaignDm(role);
    }).map((member) => member.user_id),
    owners: Object.fromEntries((characters ?? []).map((row) => [row.id, row.owner_id])),
  });
};

/** An outdated page may still name someone who left or became an NPC: nobody would take over their result */
async function notPlayed(supabase: SupabaseClient<Database>, campaignId: string, characterIds: readonly string[], locale: Locale): Promise<Response | null> {
  const ids = [...new Set(characterIds)];
  if (ids.length === 0) return null;
  const { data, error } = await supabase.from('characters').select('id').eq('campaign_id', campaignId).eq('kind', 'pc').in('id', ids);
  if (error) return contentWriteError(error, locale);
  return data.length === ids.length ? null : contentError('encounterCharacterGone', 409, locale);
}

export const POST: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId, userId } = request;
  const body = objectWith(await readJsonOrNull(context.request, SEALED_BODY_BYTES), ['action', 'encounterId', 'scope', 'keyVersion', 'iv', 'ciphertext', 'characterIds', 'characterId', 'seq', 'requestId']);
  if (!body) return contentError('invalidRequest', 400, locale);

  if (body.action === 'start') {
    if (!isCharacterList(body.characterIds)) return contentError('invalidRequest', 400, locale);
    const gone = await notPlayed(supabase, campaignId, body.characterIds, locale);
    if (gone) return gone;
    const { data, error } = await supabase.rpc('start_encounter', { p_campaign_id: campaignId, p_character_ids: body.characterIds });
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

  if (body.action === 'skipLoot') {
    const { error } = await supabase.rpc('skip_encounter_loot', { p_campaign_id: campaignId, p_encounter_id: encounterId });
    if (error) return contentWriteError(error, locale);
    return json({ success: true });
  }

  // Not ended and deleted: ending would make the clean-up remove an older fight in favour of this one
  if (body.action === 'discard') {
    const { data: member } = await supabase.from('campaign_members').select('role').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle();
    if (!isCampaignDm(toCampaignRole(member?.role))) return contentError('forbidden', 403, locale);
    // Users have no right to delete running encounters; the checks here decide
    const admin = createSupabaseServiceClient();
    if (!admin) return contentError('saveFailed', 500, locale);
    // Whatever someone else has played stays, also when a browser asks by mistake
    const [{ data: others, error: othersError }, { data: entries, error: entriesError }] = await Promise.all([
      admin.from('campaign_encounter_events').select('id').eq('encounter_id', encounterId).or(`author_id.is.null,author_id.neq.${userId}`).limit(1),
      // Read before the encounter goes: afterwards its log entries no longer name it
      admin.from('campaign_logs').select('id').eq('campaign_id', campaignId).eq('encounter_id', encounterId).eq('event', 'encounter.started'),
    ]);
    const checkError = othersError ?? entriesError;
    if (checkError) return contentWriteError(checkError, locale);
    if (!others || !entries) return contentError('saveFailed', 500, locale);
    if (others.length > 0) return contentError('revisionConflict', 409, locale);
    const { data: removed, error } = await admin
      .from('campaign_encounters')
      .delete()
      .eq('id', encounterId)
      .eq('campaign_id', campaignId)
      .eq('status', 'running')
      .eq('started_by', userId)
      .gte('started_at', new Date(Date.now() - DISCARD_MINUTES * 60_000).toISOString())
      .select('id');
    if (error) return contentWriteError(error, locale);
    if (removed.length === 0) return contentError('encounterNotRunning', 409, locale);
    // A start that failed is no event of the campaign; the encounter is gone even if this entry stays
    if (entries.length > 0) {
      const { error: logError } = await admin.from('campaign_logs').delete().in('id', entries.map((entry) => entry.id));
      if (logError) console.error('[encounters] Removing the log entry of a failed start failed:', logError.code);
    }
    return json({ success: true });
  }

  if (body.action === 'register') {
    if (!isCharacterList(body.characterIds)) return contentError('invalidRequest', 400, locale);
    const gone = await notPlayed(supabase, campaignId, body.characterIds, locale);
    if (gone) return gone;
    const { error } = await supabase.rpc('register_encounter_characters', { p_encounter_id: encounterId, p_character_ids: body.characterIds });
    if (error) return contentWriteError(error, locale);
    return json({ success: true });
  }

  if (body.action === 'confirm') {
    const { characterId, seq } = body;
    if (!isUuid(characterId) || !isInt(seq, 0, SEQ_MAX)) return contentError('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('confirm_encounter_booking', { p_encounter_id: encounterId, p_character_id: characterId, p_seq: seq });
    if (error) return contentWriteError(error, locale);
    return json({ success: true });
  }

  if (body.action === 'handover') {
    const { characterId, requestId, keyVersion, iv, ciphertext } = body;
    const size = base64ByteLength(ciphertext, REQUEST_BYTES_MAX);
    if (!isUuid(characterId) || !isUuid(requestId) || !isInt(keyVersion, 1, SEQ_MAX) || typeof iv !== 'string' || typeof ciphertext !== 'string') return contentError('invalidRequest', 400, locale);
    if (base64ByteLength(iv, 12) !== 12 || size === null || size < 17 || size > REQUEST_BYTES_MAX) return contentError('invalidRequest', 400, locale);
    const { error } = await supabase.rpc('hand_over_encounter_result', {
      p_encounter_id: encounterId,
      p_character_id: characterId,
      p_request_id: requestId,
      p_key_version: keyVersion,
      p_iv: base64ToBytea(iv),
      p_ciphertext: base64ToBytea(ciphertext),
    });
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

export const DELETE: APIRoute = async (context) => {
  const request = await contentRequest(context);
  if (request instanceof Response) return request;
  const { supabase, locale, campaignId } = request;
  const body = await readJsonObject(context.request, ['encounterId', 'force']);
  if (!body.ok) return contentError('invalidRequest', body.status, locale);
  const { encounterId, force } = body.value;
  if (!isUuid(encounterId) || (force !== undefined && typeof force !== 'boolean')) return contentError('invalidRequest', 400, locale);
  const { data: owner } = await supabase.from('campaign_encounters').select('campaign_id').eq('id', encounterId).maybeSingle();
  if (!owner || owner.campaign_id !== campaignId) return contentError('notFound', 404, locale);
  const { error } = await supabase.rpc('delete_encounter', { p_encounter_id: encounterId, p_force: force ?? false });
  // Not a failure: the dialog asks what to do about the missing confirmations
  if (error?.details === 'encounter_unconfirmed') return json({ success: true, deleted: false });
  if (error) return contentWriteError(error, locale);
  return json({ success: true, deleted: true });
};
