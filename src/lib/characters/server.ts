/**
 * Server-side helpers for characters: API route preamble, error mapping and
 * loading characters for pages. Everything here handles ciphertext only;
 * decryption happens in the browser (plan section 6).
 */
import { loadOrigins, originKey, OriginsUnreadError, type OriginColumn } from '../closing/origins';
import type { Origin } from '../crypto/formerMembers';
import { toAssetProxyUrl } from '../assets';
import type { APIContext, AstroGlobal } from 'astro';
import { resolveLocale, type Locale, translate } from '../../i18n';
import { json } from '../http';
import { logApiError } from '../api/errors';
import { createSupabaseServerClient, createSupabaseServiceClient } from '../supabase';
import { limitErrorResponse } from '../storage/media';
import { isPublicId } from '../campaign/invites';
import { campaignRoleOf, toCampaignRole } from '../campaign/roles';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CampaignRole } from '../../types/database.types';
import type { Database } from '../../types/supabase.generated';
import { canBringCharacters, isCampaignDm } from '../rbac';
import { parseCharacterRules } from '../campaign/rules';
import { supplyRules } from '../campaign/supplyRules';
import { campaignUnitSystem } from '../campaign/units';
import { CHARACTER_SECTIONS, type CharacterSectionName } from '../crypto/characterSections';
import type { CharacterOutline } from './freshRecords';
import { CHECKPOINT_SECTIONS, sameRevisions, toCheckpointReason, type StoredCheckpoint } from './checkpoints';
import {
  sectionRowToEnvelope,
  toCampaignRecipientKind,
  toCharacterSection,
  toCharacterStatus,
  byteaToBase64,
  type ApprovalRecord,
  type CampaignCharacterRecord,
  type CharacterPerson,
  type CharacterRecord,
  type WizardCampaign,
} from './wire';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ServerClient = ReturnType<typeof createSupabaseServerClient>;

export interface CharacterRequest {
  supabase: ServerClient;
  userId: string;
  locale: Locale;
}

/** Signed-in, non-admin user, or the response to send instead */
export async function characterRequest(context: APIContext): Promise<CharacterRequest | Response> {
  const locale = context.locals.locale || resolveLocale(context);
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ success: false, error: translate(locale, 'characters.errors.signInRequired') }, 401);
  if (context.locals.user?.isAdmin) return json({ success: false, error: translate(locale, 'characters.errors.adminsCannotPlay') }, 403);
  return { supabase, userId: user.id, locale };
}

export const errorResponse = (key: string, status: number, locale: Locale): Response =>
  json({ success: false, error: translate(locale, `characters.errors.${key}`) }, status);

/** The caller's latest log entry for the save that just happened; null outside a campaign */
export async function savedLogId(supabase: ServerClient, userId: string, characterId: string, event: string | undefined): Promise<string | null> {
  if (!event) return null;
  const { data } = await supabase
    .from('campaign_logs')
    .select('id')
    .eq('character_id', characterId)
    .eq('actor_id', userId)
    .eq('event', event)
    .gt('created_at', new Date(Date.now() - 60_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

/** Reasons the campaign functions (assign, rekey, release) report in `detail` */
const CAMPAIGN_ERROR_DETAILS: Record<string, [key: string, status: number]> = {
  already_assigned: ['alreadyAssigned', 409],
  not_complete: ['notComplete', 400],
  rekey_required: ['rekeyRequired', 409],
  campaign_inactive: ['campaignInactive', 409],
  campaign_keys_missing: ['campaignKeysMissing', 409],
  key_version_conflict: ['keyVersionConflict', 409],
  grants_missing: ['invalidRequest', 400],
  sections_incomplete: ['sectionsIncomplete', 409],
  not_assigned: ['notAssigned', 409],
  sheet_changed: ['sheetChanged', 409],
  self_approval: ['selfApproval', 403],
  handover_recipient: ['handoverRecipient', 400],
  inventory_incomplete: ['handoverInventory', 409],
  conversion_blocked: ['conversionBlocked', 409],
  edit_changed: ['editTaken', 409],
  not_editable: ['notEditable', 409],
};

/** Whether the character's state is in a checkpoint; null when that couldn't be read (the write before it stands) */
export async function stateKept(supabase: SupabaseClient<Database>, characterId: string): Promise<boolean | null> {
  const { data, error } = await supabase.rpc('character_state_kept', { p_character_id: characterId });
  if (error) logApiError('characters', 'Asking for the checkpoint failed', error);
  return typeof data === 'boolean' ? data : null;
}

/** Maps database errors of character writes to HTTP responses */
export function characterWriteError(
  error: { code?: string | null; message?: string | null; details?: string | null },
  locale: Locale,
): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  const known = error.details ? CAMPAIGN_ERROR_DETAILS[error.details] : undefined;
  if (known) return errorResponse(known[0], known[1], locale);
  if (error.code === '40001') return errorResponse('revisionConflict', 409, locale);
  if (error.code === '42501') {
    // Read as a plain refusal, but it may also be a grant the database lacks
    logApiError('characters', 'Refused by the database', error);
    return errorResponse('forbidden', 403, locale);
  }
  if (error.code === '23505') return errorResponse('revisionConflict', 409, locale);
  if (error.code === '23514' || error.code === '23503' || error.code === '22P02') return errorResponse('invalidRequest', 400, locale);
  logApiError('characters', 'Write failed', error);
  return errorResponse('saveFailed', 500, locale);
}

/** Runs a live load; a read that failed is answered as an error, never as an empty list */
export async function answerLoad(locale: Locale, load: () => Promise<Response>): Promise<Response> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof CharactersUnreadError) return errorResponse('loadFailed', 500, locale);
    throw error;
  }
}

/** Characters could not be read in full; an answer without the missing part would say that there is none */
export class CharactersUnreadError extends Error {}

/**
 * Logs what could not be read and refuses the whole load: pages say so
 * (`pageRead`), routes answer an error (`answerLoad`).
 */
export function noteUnread(...errors: ({ code?: string | null } | null | undefined)[]): void {
  const failed = errors.find(Boolean);
  if (!failed) return;
  logApiError('characters', 'Loading failed', failed);
  throw new CharactersUnreadError();
}

/**
 * For what only names or decorates something: null when it could not be read,
 * so the rest still comes. Never for rights, keys, signatures or a choice.
 */
export const orUnread = <T>(load: Promise<T>): Promise<T | null> =>
  load.catch((error: unknown) => {
    if (error instanceof CharactersUnreadError) return null;
    throw error;
  });

const CHARACTER_COLUMNS = 'id, public_id, status, key_version, campaign_id, rekey_required, ruleset, updated_at, reserve_campaign_id, handover_from';

/**
 * The user's own characters with the requested sections and the owner
 * grants of their current key version. Rows that fail the strict envelope
 * check are left out (shown as damaged by the browser).
 */
export async function loadOwnCharacters(
  supabase: ServerClient,
  userId: string,
  options: { sections: readonly CharacterSectionName[]; publicId?: string },
): Promise<CharacterRecord[]> {
  let query = supabase.from('characters').select(CHARACTER_COLUMNS).eq('owner_id', userId).eq('kind', 'pc').order('updated_at', { ascending: false });
  if (options.publicId) query = query.eq('public_id', options.publicId);
  const { data: characters, error } = await query;
  noteUnread(error);
  if (!characters?.length) return [];

  const ids = characters.map((character) => character.id);
  // Only the pages of one character take edits of DM roles over
  const waitingEdits = options.publicId ? supabase.from('character_edits').select('character_id').in('character_id', ids) : null;
  const [{ data: sections, error: sectionError }, { data: grants, error: grantError }, givers, edits] = await Promise.all([
    supabase
      .from('character_sections')
      .select('character_id, section, key_version, revision, iv, ciphertext, owner_signature')
      .in('character_id', ids)
      .in('section', [...options.sections]),
    supabase
      .from('character_key_grants')
      .select('character_id, section, key_version, recipient_kind, recipient_id, wrapped_key')
      .in('character_id', ids)
      .eq('owner_id', userId),
    loadPeople(supabase, characters.flatMap((character) => (character.handover_from ? [character.handover_from] : []))),
    waitingEdits,
  ]);
  noteUnread(sectionError, grantError, edits?.error);
  const origins = await originsOfSections(sections);

  return characters.flatMap((character) => {
    const status = toCharacterStatus(character.status);
    if (!status) return [];
    const record: CharacterRecord = {
      id: character.id,
      publicId: character.public_id,
      status,
      keyVersion: character.key_version,
      campaignId: character.campaign_id,
      rekeyRequired: character.rekey_required,
      ruleset: character.ruleset,
      updatedAt: character.updated_at,
      sections: {},
      shares: [],
      ...(edits?.data?.some((edit) => edit.character_id === character.id) ? { editWaits: true as const } : {}),
      ...(character.reserve_campaign_id ? { reserveCampaignId: character.reserve_campaign_id } : {}),
      ...(handoverWaits(character) ? { handoverFrom: givers.get(character.handover_from ?? '') ?? unknownPerson(character.handover_from ?? '') } : {}),
    };
    for (const grant of grants ?? []) {
      const section = toCharacterSection(grant.section);
      const recipientKind = toCampaignRecipientKind(grant.recipient_kind);
      if (grant.character_id !== character.id || grant.key_version !== character.key_version || !section || !recipientKind) continue;
      if (grant.recipient_id !== character.campaign_id) continue;
      record.shares.push({ section, recipientKind });
    }
    for (const row of sections ?? []) {
      const section = toCharacterSection(row.section);
      if (row.character_id !== character.id || !section) continue;
      const envelope = sectionRowToEnvelope(row);
      if (!envelope) continue;
      const grant = (grants ?? []).find(
        (candidate) =>
          candidate.character_id === character.id &&
          candidate.section === section &&
          candidate.key_version === row.key_version &&
          candidate.recipient_kind === 'owner' &&
          candidate.recipient_id === userId,
      );
      const origin = origins.get(originKey(character.id, section, row.revision));
      record.sections[section] = { envelope, wrappedKey: grant ? byteaToBase64(grant.wrapped_key) : null, ...(origin ? { origin } : {}) };
    }
    return [record];
  });
}

/** What is known about rows of former members; without it the browser would take them for damaged */
export async function originsOf(column: OriginColumn, ids: readonly string[]): Promise<Map<string, Origin>> {
  if (ids.length === 0) return new Map();
  try {
    return await loadOrigins(createSupabaseServiceClient(), column, ids);
  } catch (error) {
    if (!(error instanceof OriginsUnreadError)) throw error;
    throw new CharactersUnreadError();
  }
}

/** Sections whose signature went with its account */
const originsOfSections = (rows: readonly { character_id: string; owner_signature: string }[] | null) =>
  originsOf('character_id', (rows ?? []).flatMap((row) => (row.owner_signature === '\\x' ? [row.character_id] : [])));

/** Display names and public signing keys of the given users */
export async function loadPeople(supabase: ServerClient, ids: string[]): Promise<Map<string, CharacterPerson>> {
  const people = new Map<string, CharacterPerson>();
  const unique = [...new Set(ids)];
  if (unique.length === 0) return people;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, display_name, username, public_key_ed25519, public_key_mldsa, deleted_at')
    .in('id', unique);
  noteUnread(error);
  for (const row of data ?? []) {
    people.set(row.id, {
      id: row.id,
      // A deleted account keeps its keys for 30 days, never its name
      name: row.deleted_at ? '' : row.display_name || row.username,
      signingKeys:
        row.public_key_ed25519 && row.public_key_mldsa
          ? { ed25519PublicKey: row.public_key_ed25519, mldsaPublicKey: row.public_key_mldsa }
          : null,
    });
  }
  return people;
}

/** Handed over and not opened since. In a campaign only that asks for new keys, also once the giver's account is gone */
const handoverWaits = (character: { handover_from: string | null; rekey_required: boolean; campaign_id: string | null }): boolean =>
  character.handover_from !== null || (character.rekey_required && character.campaign_id !== null);

export const unknownPerson = (id: string): CharacterPerson => ({ id, name: '', signingKeys: null });

/**
 * Approvals of the given characters, newest first. RLS returns them to the
 * owner and to DM roles of the campaign; rows with malformed bytes are left
 * out.
 */
export async function loadApprovals(supabase: ServerClient, characterIds: string[]): Promise<Map<string, ApprovalRecord[]>> {
  const result = new Map<string, ApprovalRecord[]>();
  if (characterIds.length === 0) return result;
  const { data, error } = await supabase
    .from('character_approvals')
    .select('id, character_id, approver_id, revision, key_version, sheet_hash, signature, snapshot_iv, snapshot, approved_at')
    .in('character_id', characterIds)
    .order('approved_at', { ascending: false })
    .order('id', { ascending: false });
  noteUnread(error);
  const [people, origins] = await Promise.all([
    loadPeople(supabase, (data ?? []).flatMap((row) => row.approver_id ?? [])),
    originsOf('approval_id', (data ?? []).flatMap((row) => (row.approver_id ? [] : [row.id]))),
  ]);
  for (const row of data ?? []) {
    const sheetHash = byteaToBase64(row.sheet_hash);
    const signature = byteaToBase64(row.signature);
    const iv = byteaToBase64(row.snapshot_iv);
    const ct = byteaToBase64(row.snapshot);
    if (!sheetHash || signature === null || !iv || !ct) continue;
    const origin = origins.get(originKey(row.id, null, null));
    const list = result.get(row.character_id) ?? [];
    list.push({
      id: row.id,
      approver: people.get(row.approver_id ?? '') ?? unknownPerson(row.approver_id ?? ''),
      revision: row.revision,
      keyVersion: row.key_version,
      sheetHash,
      signature,
      snapshot: { iv, ct },
      approvedAt: row.approved_at,
      ...(origin ? { origin } : {}),
    });
    result.set(row.character_id, list);
  }
  return result;
}

/**
 * Characters of a campaign with the sections the caller may read (RLS) and
 * the campaign grants of their current key version.
 */
export async function loadCampaignCharacters(
  supabase: ServerClient,
  campaignId: string,
  options: { publicId?: string; kind?: 'pc' | 'npc'; /** Only these sections, without approvals */ sections?: readonly CharacterSectionName[] } = {},
): Promise<CampaignCharacterRecord[]> {
  let query = supabase
    .from('characters')
    .select('id, public_id, owner_id, status, key_version, campaign_id, rekey_required, ruleset, updated_at, reserve_campaign_id, handover_from')
    .eq('campaign_id', campaignId)
    .eq('kind', options.kind ?? 'pc')
    .order('created_at', { ascending: true });
  if (options.publicId) query = query.eq('public_id', options.publicId);
  const { data: characters, error } = await query;
  noteUnread(error);
  if (!characters?.length) return [];

  const ids = characters.map((character) => character.id);
  const [{ data: sections, error: sectionError }, { data: grants, error: grantError }, approvals, people] = await Promise.all([
    supabase
      .from('character_sections')
      .select('character_id, section, key_version, revision, iv, ciphertext, owner_signature')
      .in('character_id', ids)
      .in('section', [...(options.sections ?? CHARACTER_SECTIONS)]),
    supabase
      .from('character_key_grants')
      .select('character_id, section, key_version, recipient_kind, campaign_key_version, wrapped_key')
      .in('character_id', ids)
      .eq('recipient_id', campaignId)
      .in('recipient_kind', ['campaign', 'campaign_gm']),
    // A sheet that is opened or decided on needs them; in lists only a mark depends on them
    options.sections ? new Map<string, ApprovalRecord[]>() : options.publicId ? loadApprovals(supabase, ids) : orUnread(loadApprovals(supabase, ids)),
    loadPeople(supabase, characters.flatMap((character) => [character.owner_id, ...(character.handover_from ? [character.handover_from] : [])])),
  ]);
  noteUnread(sectionError, grantError);
  const origins = await originsOfSections(sections);

  return characters.flatMap((character) => {
    const status = toCharacterStatus(character.status);
    if (!status) return [];
    const owner = people.get(character.owner_id) ?? unknownPerson(character.owner_id);
    // Until the new owner re-encrypted a handed-over character, the former owner's signatures are on it
    const signer = handoverWaits(character) ? (people.get(character.handover_from ?? '') ?? unknownPerson(character.handover_from ?? '')) : null;
    const record: CampaignCharacterRecord = {
      id: character.id,
      publicId: character.public_id,
      status,
      keyVersion: character.key_version,
      campaignId,
      ruleset: character.ruleset,
      owner: signer ? { ...owner, signingKeys: signer.signingKeys } : owner,
      updatedAt: character.updated_at,
      sections: {},
      approvals: approvals?.get(character.id) ?? [],
      ...(approvals ? {} : { approvalsUnread: true as const }),
      ...(character.reserve_campaign_id ? { reserve: true as const } : {}),
      ...(signer ? { handoverPending: true as const } : {}),
    };
    for (const row of sections ?? []) {
      const section = toCharacterSection(row.section);
      if (row.character_id !== character.id || !section || row.key_version !== character.key_version) continue;
      const envelope = sectionRowToEnvelope(row);
      if (!envelope) continue;
      const keys = (grants ?? []).flatMap((grant) => {
        const recipientKind = toCampaignRecipientKind(grant.recipient_kind);
        if (grant.character_id !== character.id || grant.section !== section || grant.key_version !== row.key_version) return [];
        // Only for the grants of this section: converting every key for every section holds up the server
        const wrappedKey = byteaToBase64(grant.wrapped_key);
        if (!recipientKind || !wrappedKey || grant.campaign_key_version === null) return [];
        return [{ recipientKind, campaignKeyVersion: grant.campaign_key_version, wrappedKey }];
      });
      const origin = origins.get(originKey(character.id, section, row.revision));
      record.sections[section] = { envelope, grants: keys, ...(origin ? { origin } : {}) };
    }
    return [record];
  });
}

/** Status and revisions of the campaign's characters, without content: an open page asks this at every change signal and loads the rest only when something is new */
export async function loadCharacterOutline(supabase: ServerClient, campaignId: string): Promise<CharacterOutline[]> {
  const { data: characters, error } = await supabase.from('characters').select('id, status, key_version').eq('campaign_id', campaignId).eq('kind', 'pc');
  noteUnread(error);
  if (!characters?.length) return [];
  const { data: sections, error: sectionError } = await supabase
    .from('character_sections')
    .select('character_id, section, revision')
    .in('character_id', characters.map((character) => character.id))
    .in('section', ['card', 'sheet', 'state']);
  noteUnread(sectionError);
  const revisionOf = new Map((sections ?? []).map((row) => [`${row.character_id} ${row.section}`, row.revision]));
  return characters.flatMap(({ id, status: stored, key_version: keyVersion }) => {
    const status = toCharacterStatus(stored);
    const revision = (section: 'card' | 'sheet' | 'state') => revisionOf.get(`${id} ${section}`) ?? 0;
    return status ? [{ id, status, keyVersion, card: revision('card'), sheet: revision('sheet'), state: revision('state') }] : [];
  });
}

/** A member of the campaign for player management */
export interface CampaignPlayer {
  id: string;
  name: string;
  role: CampaignRole;
  /** Carries the silver crown: takes over when the owner is gone */
  deputy: boolean;
  /** Proxy URL of the profile picture, null without one */
  avatarUrl: string | null;
}

/** Members (with names and roles) and every character of the campaign (sections as RLS allows) */
export async function loadCampaignPlayers(supabase: ServerClient, campaignId: string): Promise<{ members: CampaignPlayer[]; records: CampaignCharacterRecord[] }> {
  const [{ data: rows, error: memberError }, { data: campaign, error: campaignError }, records] = await Promise.all([
    supabase.from('campaign_members').select('user_id, role').eq('campaign_id', campaignId),
    supabase.from('campaigns').select('owner_id, deputy_owner_id').eq('id', campaignId).maybeSingle(),
    loadCampaignCharacters(supabase, campaignId),
  ]);
  noteUnread(memberError, campaignError);
  const ids = (rows ?? []).map((row) => row.user_id);
  const [people, { data: pictures }] = await Promise.all([
    loadPeople(supabase, ids),
    ids.length ? supabase.from('profiles').select('id, avatar_url').in('id', ids) : Promise.resolve({ data: [] as { id: string; avatar_url: string | null }[] }),
  ]);
  const avatarOf = new Map((pictures ?? []).map((row) => [row.id, toAssetProxyUrl(row.avatar_url)]));
  const members = (rows ?? []).flatMap((row) => {
    const role = campaignRoleOf(campaign?.owner_id ?? '', row.user_id, row.role);
    const deputy = campaign?.deputy_owner_id === row.user_id;
    return role ? [{ id: row.user_id, name: people.get(row.user_id)?.name ?? '', role, deputy, avatarUrl: avatarOf.get(row.user_id) ?? null }] : [];
  });
  return { members, records };
}

/** Number of older section versions the owner keeps (for "delete older versions") */
/** Character lists of the campaign workspace (page and live reload). */
export interface CampaignCharacterLists {
  own: CharacterRecord[];
  ownApprovals: Record<string, ApprovalRecord[]>;
  /** The approvals of the own characters could not be read */
  approvalsUnread?: true;
  /** Own characters that have no play state yet: nobody has played them, so they are unhurt */
  untouched?: string[];
  others: CampaignCharacterRecord[];
}

/**
 * Own characters in the campaign (with owner grants and approvals) and
 * everyone else's (sections as RLS allows). `canBring` is false for guests.
 */
export async function loadCampaignCharacterLists(
  supabase: ServerClient,
  userId: string,
  campaignId: string,
  canBring: boolean,
): Promise<CampaignCharacterLists> {
  const [own, campaignCharacters] = await Promise.all([
    canBring
      ? loadOwnCharacters(supabase, userId, { sections: ['card', 'sheet', 'state'] }).then((records) => records.filter((record) => record.campaignId === campaignId))
      : Promise.resolve([]),
    loadCampaignCharacters(supabase, campaignId),
  ]);
  // The list opens without them
  const approvals = await orUnread(loadApprovals(supabase, own.map((record) => record.id)));
  const untouched = own.filter((record) => !record.sections.state).map((record) => record.id);
  return { own, ownApprovals: Object.fromEntries(approvals ?? []), ...(approvals ? {} : { approvalsUnread: true as const }), untouched, others: campaignCharacters.filter((record) => record.owner.id !== userId) };
}

/** Byte length of a bytea column as PostgREST returns it (`\\x` hex) */
const byteaLength = (value: unknown): number => (typeof value === 'string' && value.startsWith('\\x') ? (value.length - 2) / 2 : 0);

/**
 * Checkpoints of an own character, newest first, with the owner's wrapped
 * key of each section's key version (null when that key is gone).
 */
export async function loadCheckpoints(supabase: ServerClient, userId: string, characterId: string): Promise<StoredCheckpoint[]> {
  const { data: checkpoints, error } = await supabase
    .from('character_checkpoints')
    .select('id, reason, created_at')
    .eq('character_id', characterId)
    .eq('owner_id', userId)
    .order('created_at', { ascending: false });
  noteUnread(error);
  if (!checkpoints?.length) return [];
  const [{ data: sections, error: sectionError }, { data: live, error: liveError }, { data: grants, error: grantError }] = await Promise.all([
    supabase
      .from('character_checkpoint_sections')
      .select('checkpoint_id, section, key_version, revision, iv, ciphertext, owner_signature')
      .in('checkpoint_id', checkpoints.map((checkpoint) => checkpoint.id)),
    supabase.from('character_sections').select('section, key_version, revision').eq('character_id', characterId).in('section', [...CHECKPOINT_SECTIONS]),
    supabase
      .from('character_key_grants')
      .select('section, key_version, wrapped_key')
      .eq('character_id', characterId)
      .eq('recipient_kind', 'owner')
      .eq('recipient_id', userId),
  ]);
  noteUnread(sectionError, liveError, grantError);
  const liveRows = (live ?? []).map((row) => ({ section: row.section, keyVersion: row.key_version, revision: row.revision }));
  return checkpoints.flatMap((checkpoint) => {
    const reason = toCheckpointReason(checkpoint.reason);
    if (!reason) return [];
    const own = (sections ?? []).filter((row) => row.checkpoint_id === checkpoint.id);
    const stored: StoredCheckpoint['sections'] = {};
    let bytes = 0;
    for (const row of own) {
      const section = toCharacterSection(row.section);
      const envelope = sectionRowToEnvelope(row);
      if (!section || section === 'state' || !envelope) continue;
      const grant = (grants ?? []).find((candidate) => candidate.section === section && candidate.key_version === row.key_version);
      stored[section] = { envelope, wrappedKey: grant ? byteaToBase64(grant.wrapped_key) : null };
      bytes += byteaLength(row.iv) + byteaLength(row.ciphertext) + byteaLength(row.owner_signature);
    }
    const revisions = own.map((row) => ({ section: row.section, keyVersion: row.key_version, revision: row.revision }));
    return [{ id: checkpoint.id, reason, createdAt: checkpoint.created_at, bytes, sections: stored, matchesCurrent: sameRevisions(revisions, liveRows) }];
  });
}

/** Campaign a new character joins when the wizard completes (plan section 6.11) */
export type { WizardCampaign };

/**
 * The campaign of `?campaign=<public_id>`, when the user is a member who may
 * bring characters; null otherwise (the wizard then runs without context).
 */
export async function loadWizardCampaign(supabase: ServerClient, userId: string, publicId: string | null): Promise<WizardCampaign | null> {
  const normalized = publicId?.toLowerCase() ?? null;
  if (!isPublicId(normalized)) return null;
  const { data: campaign, error } = await supabase.from('campaigns').select('id, public_id, title, character_rules, module_settings').eq('public_id', normalized).maybeSingle();
  noteUnread(error);
  if (!campaign) return null;
  const { data: member, error: memberError } = await supabase
    .from('campaign_members')
    .select('role')
    .eq('campaign_id', campaign.id)
    .eq('user_id', userId)
    .maybeSingle();
  noteUnread(memberError);
  const role = toCampaignRole(member?.role);
  if (!canBringCharacters(role)) return null;
  return {
    id: campaign.id,
    publicId: campaign.public_id,
    title: campaign.title,
    rules: parseCharacterRules(campaign.character_rules),
    supplies: supplyRules(campaign.module_settings),
    units: campaignUnitSystem(campaign.module_settings),
    ...(isCampaignDm(role) ? { dm: true as const } : {}),
  };
}

/** Page preamble: the signed-in user or a redirect */
export async function characterPage(Astro: AstroGlobal): Promise<{ supabase: ServerClient; userId: string } | Response> {
  const supabase = createSupabaseServerClient(Astro);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Astro.redirect('/login?redirect=' + encodeURIComponent(Astro.url.pathname + Astro.url.search));
  if (Astro.locals.user?.isAdmin) return Astro.redirect('/admin');
  return { supabase, userId: user.id };
}
