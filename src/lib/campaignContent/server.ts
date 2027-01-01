/**
 * Server-side helpers for campaign content: API preamble, error mapping and
 * loading rows with the grants the caller may use. Ciphertext only.
 */
import type { APIContext } from 'astro';
import { resolveLocale, type Locale, translate } from '../../i18n';
import { json } from '../http';
import { logApiError } from '../api/errors';
import { allPages, idChunks } from '../api/paging';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../supabase';
import { loadOrigins, originKey, OriginsUnreadError } from '../closing/origins';
import type { Origin } from '../crypto/formerMembers';
import { limitErrorResponse } from '../storage/media';
import { CharactersUnreadError, loadPeople, noteUnread, orUnread, UUID } from '../characters/server';
import { toCampaignContentKind, toCampaignContentVisibility, type CampaignContentKind } from '../../types/database.types';
import { CONTENT_TAKEN, rowToEnvelope, rowToGrant, type ContentGrant, type ContentRecord, type ContentRevisionRecord } from './wire';

type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export interface ContentRequest {
  supabase: ServerClient;
  userId: string;
  locale: Locale;
  campaignId: string;
}

export const contentError = (key: string, status: number, locale: Locale): Response =>
  json({ success: false, error: translate(locale, `campaignContent.errors.${key}`) }, status);

/** Signed-in user and a well-formed campaign id, or the response to send instead */
export async function contentRequest(context: APIContext): Promise<ContentRequest | Response> {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return contentError('signInRequired', 401, locale);
  const campaignId = context.params.id ?? '';
  if (!UUID.test(campaignId)) return contentError('notFound', 404, locale);
  return { supabase, userId: user.id, locale, campaignId };
}

/** Reasons save_campaign_content and its triggers report in `detail` */
const DETAILS: Record<string, [key: string, status: number]> = {
  revision_conflict: ['revisionConflict', 409],
  key_version_conflict: ['keyVersionConflict', 409],
  grants_missing: ['grantsMissing', 400],
  campaign_inactive: ['campaignInactive', 409],
  campaign_keys_missing: ['campaignKeysMissing', 409],
  // Running and paused fights (plan 20261221_plan_next_stage/02, phase 4)
  encounter_running: ['encounterRunning', 409],
  encounter_paused: ['encounterPaused', 409],
  encounter_not_running: ['encounterNotRunning', 409],
  encounter_not_paused: ['encounterNotPaused', 409],
  encounter_paused_limit: ['encounterPausedLimit', 409],
  // Past fights (phase 3)
  encounter_not_ended: ['encounterNotEnded', 409],
  encounter_confirmed: ['encounterConfirmed', 409],
  loot_distributed: ['lootDistributed', 409],
  // Passing documents on (plan 07, phase 3)
  handover_conflict: ['documentMoved', 409],
  document_shared: ['documentShared', 403],
  // Fog on maps (plan 20261225_plan_map_fog.md); no conflicts, trying again changes nothing
  map_visible: ['mapVisible', 400],
  map_fog: ['mapFog', 400],
  map_group_gone: ['mapGroupGone', 400],
};

export function contentWriteError(error: { code?: string | null; message?: string | null; details?: string | null }, locale: Locale): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  const known = error.details ? DETAILS[error.details] : undefined;
  if (known) return contentError(known[0], known[1], locale);
  // A document on the table of a trade (plan 07); no conflict, trying again changes nothing
  if (error.details === 'paper_on_table') return json({ success: false, error: translate(locale, 'documents.trade.errors.onTable') }, 403);
  // The code tells a taken id from the other conflicts (fight reports, src/lib/encounters/reports.ts)
  if (error.code === '23505') return json({ success: false, error: translate(locale, 'campaignContent.errors.revisionConflict'), code: CONTENT_TAKEN }, 409);
  if (error.code === '40001') return contentError('revisionConflict', 409, locale);
  // Two writes that waited for each other: nothing was stored, the same request works a moment later
  if (error.code === '40P01') return contentError('busy', 409, locale);
  if (error.code === '42501') {
    // Read as a plain refusal, but it may also be a grant the database lacks
    logApiError('campaign-content', 'Refused by the database', error);
    return contentError('forbidden', 403, locale);
  }
  if (['23514', '23503', '22023', '22P02'].includes(error.code ?? '')) return contentError('invalidRequest', 400, locale);
  logApiError('campaign-content', 'Write failed', error);
  return contentError('saveFailed', 500, locale);
}

const CONTENT_COLUMNS =
  'id, campaign_id, kind, visibility, key_version, revision, iv, ciphertext, signature, author_id, creator_id, rekey_required, withheld, created_at, updated_at';

/**
 * Who a row was signed for. One taken from the players without a new signature
 * (`withhold_content`) stands with DM roles, who still have to check it as what
 * it was; `withheld` says so.
 */
const signedVisibility = (row: { visibility: string; withheld: boolean }) => toCampaignContentVisibility(row.withheld ? 'party' : row.visibility);

/** Key grants of the given content rows that RLS shows the caller */
async function loadGrants(supabase: ServerClient, campaignId: string, ids: readonly string[]) {
  const parts = await Promise.all(
    idChunks(ids).map((chunk) =>
      allPages('campaign-content', (from, to) =>
        supabase
          .from('campaign_content_key_grants')
          .select('id, content_id, key_version, recipient_kind, recipient_id, campaign_key_version, wrapped_key')
          .eq('campaign_id', campaignId)
          .in('content_id', chunk)
          .order('id')
          .range(from, to),
      ),
    ),
  );
  return parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);
}

/**
 * Kinds an outline names only when asked for them. Pages opened before a kind existed refuse an answer
 * that names it, and with it everything they do by the outline; nothing follows these kinds there.
 * Every new kind goes in here (outline.test.ts).
 */
export const KINDS_ON_REQUEST: readonly CampaignContentKind[] = ['npc_secret', 'picture_albums', 'sheet_allowance', 'world_ties', 'travel_means'];

/** Kind, visibility and pending key change of every row the caller may read (RLS). With `kinds` the database checks the rights of those rows only. */
export async function loadContentOutline(supabase: ServerClient, campaignId: string, kinds: readonly CampaignContentKind[] = []): Promise<Pick<ContentRecord, 'id' | 'kind' | 'visibility' | 'rekeyRequired' | 'withheld'>[] | null> {
  const rows = await allPages('campaign-content', (from, to) => {
    const query = supabase.from('campaign_content').select('id, kind, visibility, rekey_required, withheld').eq('campaign_id', campaignId);
    return (kinds.length > 0 ? query.in('kind', [...kinds]) : query.not('kind', 'in', `(${KINDS_ON_REQUEST.join(',')})`)).order('id').range(from, to);
  });
  return (
    rows?.flatMap((row) => {
      const kind = toCampaignContentKind(row.kind);
      const visibility = signedVisibility(row);
      return kind && visibility ? [{ id: row.id, kind, visibility, rekeyRequired: row.rekey_required, ...(row.withheld ? { withheld: true } : {}) }] : [];
    }) ?? null
  );
}

/** What is known about rows whose author deleted their account; null when it can't be read */
async function contentOrigins(ids: readonly string[]): Promise<Map<string, Origin> | null> {
  if (ids.length === 0) return new Map();
  try {
    return await loadOrigins(createSupabaseServiceClient(), 'content_id', ids);
  } catch (error) {
    if (error instanceof OriginsUnreadError) return null;
    throw error;
  }
}

/**
 * Content of a campaign the caller may read (RLS), newest first, with the
 * grants of the current key version RLS shows the caller and the authors'
 * public signing keys. Rows that fail the strict envelope check are left out.
 */
export async function loadCampaignContent(
  supabase: ServerClient,
  campaignId: string,
  options: { kinds?: readonly CampaignContentKind[]; id?: string } = {},
): Promise<ContentRecord[] | null> {
  const rows = await allPages('campaign-content', (from, to) => {
    let query = supabase.from('campaign_content').select(CONTENT_COLUMNS).eq('campaign_id', campaignId);
    if (options.kinds?.length) query = query.in('kind', [...options.kinds]);
    if (options.id) query = query.eq('id', options.id);
    return query.order('updated_at', { ascending: false }).order('id').range(from, to);
  });
  if (!rows) return null;
  if (!rows.length) return [];

  const ids = rows.map((row) => row.id);
  const [grantRows, people, origins] = await Promise.all([
    loadGrants(supabase, campaignId, ids),
    orUnread(loadPeople(supabase, rows.flatMap((row) => (row.author_id ? [row.author_id] : [])))),
    contentOrigins(rows.flatMap((row) => (row.author_id ? [] : [row.id]))),
  ]);
  // Without its author's keys, or what a DM confirmed, a row would look forged
  if (!grantRows || !people || !origins) return null;

  const grantsByContent = new Map<string, ContentGrant[]>();
  for (const row of grantRows) {
    const grant = rowToGrant(row);
    if (!grant) continue;
    const list = grantsByContent.get(row.content_id) ?? [];
    list.push(grant);
    grantsByContent.set(row.content_id, list);
  }

  return rows.flatMap((row) => {
    const kind = toCampaignContentKind(row.kind);
    const visibility = signedVisibility(row);
    const envelope = rowToEnvelope(row);
    if (!kind || !visibility || !envelope) return [];
    const origin = origins.get(originKey(row.id, null, row.revision));
    const record: ContentRecord = {
      id: row.id,
      campaignId: row.campaign_id,
      kind,
      visibility,
      envelope,
      author: row.author_id ? (people.get(row.author_id) ?? null) : null,
      ...(origin ? { origin } : {}),
      creatorId: row.creator_id,
      rekeyRequired: row.rekey_required,
      ...(row.withheld ? { withheld: true } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      grants: (grantsByContent.get(row.id) ?? []).filter((grant) => grant.keyVersion === row.key_version),
    };
    return [record];
  });
}

/** Older versions of one content row, newest first (RLS: DM roles only) */
export async function loadContentRevisions(supabase: ServerClient, campaignId: string, contentId: string): Promise<ContentRevisionRecord[]> {
  const { data: rows, error } = await supabase
    .from('campaign_content_revisions')
    .select('revision, visibility, key_version, iv, ciphertext, signature, author_id, saved_at')
    .eq('campaign_id', campaignId)
    .eq('content_id', contentId)
    .order('revision', { ascending: false });
  noteUnread(error);
  if (!rows?.length) return [];
  const [people, origins] = await Promise.all([
    loadPeople(supabase, rows.flatMap((row) => row.author_id ?? [])),
    contentOrigins(rows.some((row) => !row.author_id) ? [contentId] : []),
  ]);
  if (!origins) throw new CharactersUnreadError();
  return rows.flatMap((row) => {
    const visibility = toCampaignContentVisibility(row.visibility);
    const envelope = rowToEnvelope(row);
    if (!visibility || !envelope) return [];
    const origin = origins.get(originKey(contentId, null, row.revision));
    return [{ revision: row.revision, visibility, envelope, author: row.author_id ? (people.get(row.author_id) ?? null) : null, ...(origin ? { origin } : {}), savedAt: row.saved_at }];
  });
}
