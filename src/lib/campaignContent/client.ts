/**
 * Browser side of campaign content (phase 10.1): opening rows with the
 * caller's keys, sealing new revisions, re-keying and the API calls.
 *
 * Opening verifies the author's signature before decrypting, then the strict
 * payload parser runs; a row that fails any step is reported as damaged,
 * never shown in part.
 */
import { markPart, mayUse, signerOf, type FormerMark } from '../crypto/formerMembers';
import { changedKeys, type CampaignKeys } from '../campaign/keys';
import { noteRow, noteRows } from '../campaign/missingKeys';
import type { Identity } from '../crypto/identity';
import type { HybridPublicKeys } from '../crypto/types';
import {
  ContentError,
  generateContentKey,
  openContent,
  sealContent,
  unwrapContentKey,
  uuidV7,
  wrapContentKey,
  type ContentContext,
  type ContentKeyContext,
} from '../crypto/campaignContent';
import { KeyWrapError } from '../crypto/keyWrap';
import { localStorageRevisionStore, type RevisionStore } from '../crypto/revisionGuard';
import type { CampaignContentKind, CampaignContentVisibility } from '../../types/database.types';
import { parseContentPayload, type ContentIn, type ContentKinds, type KindIn } from './registry';
import { CONTENT_TAKEN, DELETABLE_IDS, contentOutlineWire, contentRecordWire, contentRevisionWire, type ContentGrant, type ContentGrantInput, type ContentRecord, type ContentRevisionRecord, type SaveContentBody, toSaveBody } from './wire';
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, looseObject, raw, type Parser } from '../api/wire';
import { isObject } from '../validate';
import { peekShared, share, shared } from '../api/shared';

export class ContentRequestError extends Error {
  readonly status: number;
  /** A new row's id is in use already */
  readonly taken: boolean;

  constructor(status: number, message: string, taken = false) {
    super(message);
    this.status = status;
    this.taken = taken;
  }
}

const contentUrl = (campaignId: string, contentId?: string) =>
  `/api/campaigns/${campaignId}/content${contentId ? `/${contentId}` : ''}`;

// Without a server text the views show their own fallback (empty message)
const contentError: ErrorFactory = (status, message, body) => new ContentRequestError(status, message ?? '', isObject(body) && body.code === CONTENT_TAKEN);

function request(url: string, init?: RequestInit): Promise<unknown>;
function request<T>(url: string, init: RequestInit | undefined, parser: Parser<T>): Promise<T>;
function request(url: string, init: RequestInit = {}, parser: Parser<unknown> = raw): Promise<unknown> {
  return fetchWire(url, init, parser, contentError);
}

/** What changes content or who may read it */
const CONTENT_TABLES = ['campaign_content', 'campaign_members', 'campaign_party_members', 'campaign_keys', 'campaigns', 'characters', 'campaign_npcs', 'campaign_encounters', 'campaign_document_seals', 'campaign_document_steps'] as const;

async function requestContent(campaignId: string, kinds: readonly CampaignContentKind[]): Promise<ContentRecord[]> {
  return (await request(`${contentUrl(campaignId)}?kind=${kinds.join(',')}`, undefined, looseObject({ content: arr(contentRecordWire) }))).content;
}

/** Content of the named kinds as it is on the server now: for who needs an answer younger than another one (world/together.ts) */
export const requestCampaignContent = requestContent;

/** Newest first, as the server answers */
const byUpdate = (a: ContentRecord, b: ContentRecord) => (a.updatedAt === b.updatedAt ? (a.id < b.id ? -1 : 1) : a.updatedAt < b.updatedAt ? 1 : -1);

/** One row as it is on the server now, or null when it is gone: for writes that would bring back what another browser took away */
export async function requestContentRow(campaignId: string, contentId: string): Promise<ContentRecord | null> {
  try {
    return (await request(contentUrl(campaignId, contentId), undefined, looseObject({ content: contentRecordWire }))).content;
  } catch (err) {
    if (err instanceof ContentRequestError && err.status === 404) return null;
    throw err;
  }
}

/**
 * Content of the named kinds, newest first. Islands of a page share one load
 * per kind (api/shared.ts); only kinds nobody has loaded are requested, in
 * one request.
 */
export async function fetchCampaignContent(campaignId: string, kinds: readonly CampaignContentKind[]): Promise<ContentRecord[]> {
  const keyOf = (kind: CampaignContentKind) => `content:${campaignId}:${kind}`;
  const parts: Promise<ContentRecord[]>[] = [];
  const missing: CampaignContentKind[] = [];
  for (const kind of new Set(kinds)) {
    const known = peekShared<ContentRecord[]>(keyOf(kind));
    if (known) parts.push(known);
    else missing.push(kind);
  }
  if (missing.length > 0) {
    const load = requestContent(campaignId, missing).then((rows) => {
      noteRows(campaignId, missing, new Set(rows.map((row) => row.id)));
      return rows;
    });
    for (const kind of missing) parts.push(share(keyOf(kind), { campaignId, tables: CONTENT_TABLES }, load.then((rows) => rows.filter((row) => row.kind === kind))));
  }
  return (await Promise.all(parts)).flat().sort(byUpdate);
}

/** A row without its text: enough to see whether there is anything to do */
export type ContentOutline = Pick<ContentRecord, 'id' | 'kind' | 'visibility' | 'rekeyRequired' | 'withheld'>;

/** Every row of the campaign the caller reads, without texts and keys, as it is on the server now */
export async function requestContentOutline(campaignId: string, kind?: CampaignContentKind): Promise<readonly ContentOutline[]> {
  return (await request(`${contentUrl(campaignId)}?outline=1${kind ? `&kind=${kind}` : ''}`, undefined, looseObject({ outline: arr(contentOutlineWire) }))).outline;
}

/**
 * The outline, shared by everything on the page that looks for work. Who needs
 * one kind only names it: a large campaign has thousands of rows, and the
 * database checks the rights of each.
 */
export const fetchContentOutline = (campaignId: string, kind?: CampaignContentKind): Promise<readonly ContentOutline[]> =>
  shared(kind ? `outline:${campaignId}:${kind}` : `outline:${campaignId}`, { campaignId, tables: CONTENT_TABLES }, () => requestContentOutline(campaignId, kind));

export async function deleteCampaignContent(campaignId: string, contentId: string): Promise<void> {
  await request(contentUrl(campaignId, contentId), { method: 'DELETE' });
}

/**
 * Throws what deleting these rows would answer, and deletes nothing. For
 * whatever consists of several rows: name all of them, or a refusal in the
 * middle leaves half of it.
 */
export async function checkDeletable(campaignId: string, ids: readonly string[]): Promise<void> {
  for (let start = 0; start < ids.length; start += DELETABLE_IDS) {
    await request(contentUrl(campaignId, 'deletable'), { method: 'POST', body: JSON.stringify({ ids: ids.slice(start, start + DELETABLE_IDS) }) });
  }
}

/** DM roles: takes a row from these players, or from all of them, without storing it anew (only for runs.ts) */
export async function withholdContent(campaignId: string, contentId: string, userIds?: readonly string[]): Promise<void> {
  await request(contentUrl(campaignId, 'withhold'), { method: 'POST', body: JSON.stringify({ id: contentId, ...(userIds ? { userIds } : {}) }) });
}

// ---------------------------------------------------------------------------
// Opening
// ---------------------------------------------------------------------------

/** Key and counters of a row the browser holds open */
export interface ContentHandle {
  id: string;
  campaignId: string;
  kind: CampaignContentKind;
  visibility: CampaignContentVisibility;
  key: Uint8Array;
  keyVersion: number;
  revision: number;
  /** Members with a key of this version, as far as the caller sees them */
  holders?: readonly string[];
  /** Its author deleted their account; what may act on it asks `mayUse` */
  former?: FormerMark;
  /** Players can't read it although its author signed it for them (runs.ts) */
  withheld?: true;
}

export type OpenContentResult<M extends ContentKinds> =
  | { ok: true; value: ContentIn<M>; handle: ContentHandle; rollback: boolean }
  | { ok: false; reason: 'no-key' | 'unsigned' | 'damaged' };

const revisionStore: RevisionStore = localStorageRevisionStore('campaign-realms.content-revision.');

/** Remembers the highest verified revision; a lower one later is a rollback */
function checkContentRevision(contentId: string, revision: number): boolean {
  const seen = revisionStore.get(contentId);
  if (seen !== null && revision < seen) return true;
  if (seen !== revision) revisionStore.set(contentId, revision);
  return false;
}

/** The first grant of the record the caller can open, with what opens it */
async function openContentKey(record: ContentRecord, keys: CampaignKeys, identity: Identity): Promise<Uint8Array | null> {
  const keyVersion = record.envelope.keyVersion;
  const attempts: [ContentGrant, Parameters<typeof unwrapContentKey>[2]][] = [];
  for (const grant of record.grants) {
    if (grant.keyVersion !== keyVersion) continue;
    if (grant.recipientKind === 'campaign' && keys.keys.campaign && grant.campaignKeyVersion === keys.keys.campaign.version) {
      attempts.push([grant, { campaignKey: keys.keys.campaign.key }]);
    } else if (grant.recipientKind === 'campaign_gm' && keys.dmKeypair && grant.campaignKeyVersion === keys.keys.dm?.version) {
      attempts.push([grant, { privateKeys: keys.dmKeypair.privateKeys }]);
    } else if (grant.recipientKind === 'user' && grant.recipientId === identity.userId) {
      attempts.push([grant, { privateKeys: identity.privateKeys }]);
    }
  }
  for (const [grant, unwrapper] of attempts) {
    const ctx: ContentKeyContext = { contentId: record.id, keyVersion, recipientKind: grant.recipientKind, recipientId: grant.recipientId };
    try {
      return await unwrapContentKey(grant.wrappedKey, ctx, unwrapper);
    } catch (err) {
      if (!(err instanceof KeyWrapError)) throw err;
    }
  }
  return null;
}

/** One version of a row as its confirmation names it */
const contentRow = (id: string, revision: number) => ({ target: 'content' as const, id, section: null, revision, authorRole: null, distributionId: null });

const contextOf = (record: ContentRecord): ContentContext => ({
  campaignId: record.campaignId,
  contentId: record.id,
  kind: record.kind,
  visibility: record.visibility,
  keyVersion: record.envelope.keyVersion,
  revision: record.envelope.revision,
});

/** Opens a row with the parsers of `kinds`; a row of a kind missing there counts as damaged */
export async function openCampaignContent<M extends ContentKinds>(kinds: M, record: ContentRecord, keys: CampaignKeys, identity: Identity): Promise<OpenContentResult<M>> {
  let opened = false;
  try {
    const result = await openRow(kinds, record, keys, identity);
    opened = result.ok;
    return result;
  } finally {
    noteRow(record.campaignId, record.id, record.kind, opened);
  }
}

async function openRow<M extends ContentKinds>(kinds: M, record: ContentRecord, keys: CampaignKeys, identity: Identity): Promise<OpenContentResult<M>> {
  const signer = signerOf(record.envelope.sig, record.author?.signingKeys, record.origin, contentRow(record.id, record.envelope.revision));
  if (!signer) return { ok: false, reason: 'unsigned' };
  const key = await openContentKey(record, keys, identity);
  if (!key) return { ok: false, reason: 'no-key' };
  let raw: unknown;
  try {
    raw = await openContent(key, contextOf(record), record.envelope, signer);
  } catch (err) {
    if (err instanceof ContentError) return { ok: false, reason: 'damaged' };
    throw err;
  }
  const parsed = parseContentPayload(kinds, record.kind, raw);
  if (!parsed.ok) return { ok: false, reason: 'damaged' };
  // Recorded only after the signature was verified
  const rollback = checkContentRevision(record.id, record.envelope.revision);
  return {
    ok: true,
    value: parsed.value,
    rollback,
    handle: {
      id: record.id,
      campaignId: record.campaignId,
      kind: record.kind,
      visibility: record.visibility,
      key,
      keyVersion: record.envelope.keyVersion,
      revision: record.envelope.revision,
      holders: record.grants.flatMap((grant) => (grant.recipientKind === 'user' ? [grant.recipientId] : [])),
      ...markPart(record.envelope.sig, record.origin),
      ...(record.withheld ? { withheld: true } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

/** A member who receives a 'selected' content key */
export interface ContentRecipient {
  userId: string;
  publicKeys: HybridPublicKeys;
}

export interface SaveContentInput<K extends CampaignContentKind> {
  campaignId: string;
  kind: K;
  visibility: CampaignContentVisibility;
  /** Checked with the strict parser before anything is sealed */
  payload: unknown;
  /** The open row for updates; omitted for new content */
  previous?: ContentHandle;
  /** Id of new content when another row must name it first (the DM part of a commoner names its profile) */
  id?: string;
  /** Members of 'selected' content (DM roles get the key through the DM key) */
  recipients?: ContentRecipient[];
  /** Forces a new content key, e.g. after a member left (rekey_required) */
  rekey?: boolean;
  /** The outside of a document names its inside to the server */
  textId?: string;
}

export class ContentSaveError extends Error {
  readonly code: 'invalid-payload' | 'keys-missing';

  constructor(code: ContentSaveError['code']) {
    super(`Campaign content: ${code}`);
    this.code = code;
  }
}

/** True when nothing was stored for certain; without an answer the row may exist and needs the files it names */
export const surelyNotStored = (err: unknown): boolean => err instanceof ContentSaveError || (err instanceof ContentRequestError && err.status >= 400 && err.status < 500);

/**
 * Grants of a content key: 'party' content for the campaign key; 'gm' and
 * 'selected' content for the DM key, 'selected' content also for each
 * recipient.
 */
export async function buildContentGrants(
  key: Uint8Array,
  contentId: string,
  keyVersion: number,
  visibility: CampaignContentVisibility,
  keys: CampaignKeys,
  recipients: readonly ContentRecipient[] = [],
): Promise<ContentGrantInput[]> {
  const campaignId = keys.campaignId;
  if (visibility === 'party') {
    const campaign = keys.keys.campaign;
    if (!campaign) throw new ContentSaveError('keys-missing');
    const ctx: ContentKeyContext = { contentId, keyVersion, recipientKind: 'campaign', recipientId: campaignId };
    return [{ recipientKind: 'campaign', recipientId: campaignId, campaignKeyVersion: campaign.version, wrappedKey: await wrapContentKey(key, ctx, { campaignKey: campaign.key }) }];
  }
  const dmPublicKeys = keys.state.dmPublicKeys;
  const dmVersion = keys.state.versions.dm;
  if (!dmPublicKeys || dmVersion === 0) throw new ContentSaveError('keys-missing');
  const grants: ContentGrantInput[] = [
    {
      recipientKind: 'campaign_gm',
      recipientId: campaignId,
      campaignKeyVersion: dmVersion,
      wrappedKey: await wrapContentKey(key, { contentId, keyVersion, recipientKind: 'campaign_gm', recipientId: campaignId }, { publicKeys: dmPublicKeys }),
    },
  ];
  if (visibility === 'selected') {
    const seen = new Set<string>();
    for (const recipient of recipients) {
      if (seen.has(recipient.userId)) continue;
      seen.add(recipient.userId);
      const ctx: ContentKeyContext = { contentId, keyVersion, recipientKind: 'user', recipientId: recipient.userId };
      grants.push({ recipientKind: 'user', recipientId: recipient.userId, wrappedKey: await wrapContentKey(key, ctx, { publicKeys: recipient.publicKeys }) });
    }
  }
  return grants;
}

/** A sealed revision, ready to be sent: what the server stores, and the handle once it did */
export interface SealedSave {
  body: SaveContentBody;
  handle: ContentHandle;
}

/** A new version of something nobody stands for, saved by a program that doesn't show it */
export class UnconfirmedError extends Error {}

let unconfirmedRefused = false;
/** The assistant (mcp/): nobody reads what it saves, so it never signs what no DM has confirmed */
export const refuseUnconfirmed = (refuse = true): void => {
  unconfirmedRefused = refuse;
};

/**
 * Seals a new revision without storing it. New content gets a fresh id and
 * key; a visibility change, a change of recipients or `rekey` gets a new key
 * version with a complete grant set; anything else keeps the key.
 */
export async function sealCampaignContent<M extends ContentKinds>(kinds: M, input: SaveContentInput<KindIn<M>>, keys: CampaignKeys, identity: Identity): Promise<SealedSave> {
  if (!parseContentPayload(kinds, input.kind, input.payload).ok) throw new ContentSaveError('invalid-payload');
  const previous = input.previous;
  if (unconfirmedRefused && previous && !mayUse(previous)) throw new UnconfirmedError('Nobody has confirmed this entry of a former member yet.');
  const needsNewKey = !previous || input.rekey || previous.withheld || previous.visibility !== input.visibility || (input.visibility === 'selected' && input.recipients !== undefined);
  const id = previous?.id ?? input.id ?? uuidV7();
  const key = needsNewKey ? generateContentKey() : previous.key;
  const keyVersion = !previous ? 1 : needsNewKey ? previous.keyVersion + 1 : previous.keyVersion;
  const revision = previous ? previous.revision + 1 : 1;

  const ctx: ContentContext = { campaignId: input.campaignId, contentId: id, kind: input.kind, visibility: input.visibility, keyVersion, revision };
  const envelope = await sealContent(key, ctx, input.payload, identity.signingKeys);
  const grants = needsNewKey ? await buildContentGrants(key, id, keyVersion, input.visibility, keys, input.recipients) : [];
  const holders = needsNewKey ? grants.flatMap((grant) => (grant.recipientKind === 'user' ? [grant.recipientId] : [])) : previous.holders;
  return {
    body: toSaveBody(input, envelope, grants, previous?.holders),
    handle: { id, campaignId: input.campaignId, kind: input.kind, visibility: input.visibility, key, keyVersion, revision, holders },
  };
}

/** The server stored a sealed revision; returns its handle */
export function sealedStored({ handle }: SealedSave): ContentHandle {
  checkContentRevision(handle.id, handle.revision);
  return handle;
}

/**
 * Seals and stores a new revision. Returns the handle of the stored revision.
 * A form may have been open while the campaign's keys were replaced: then the
 * new ones are fetched and it is sealed for them, so nothing typed is lost.
 */
export async function saveCampaignContent<M extends ContentKinds>(kinds: M, input: SaveContentInput<KindIn<M>>, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> {
  const send = async (sealed: SealedSave) => {
    await request(contentUrl(input.campaignId, sealed.handle.id), { method: 'PUT', body: JSON.stringify(sealed.body) });
    return sealedStored(sealed);
  };
  const sealed = await sealCampaignContent(kinds, input, keys, identity);
  try {
    return await send(sealed);
  } catch (err) {
    const newKey = sealed.handle.keyVersion !== input.previous?.keyVersion;
    if (!newKey || !(err instanceof ContentRequestError) || err.status !== 409) throw err;
    const changed = await changedKeys(keys, identity);
    if (!changed) throw err;
    return send(await sealCampaignContent(kinds, input.previous ? input : { ...input, id: sealed.handle.id }, changed, identity));
  }
}

// ---------------------------------------------------------------------------
// History (plan section 7.8)
// ---------------------------------------------------------------------------

export async function fetchContentRevisions(campaignId: string, contentId: string): Promise<ContentRevisionRecord[]> {
  return (await request(`${contentUrl(campaignId, contentId)}/revisions`, undefined, looseObject({ revisions: arr(contentRevisionWire) }))).revisions;
}

export type OpenRevisionResult<M extends ContentKinds> = { ok: true; revision: number; savedAt: string; authorName: string | null; value: ContentIn<M>; former?: FormerMark } | { ok: false; revision: number; reason: 'no-key' | 'unsigned' | 'damaged' };

/**
 * Opens an older version with the key of the current one. Versions of an
 * older key version can't be opened: their grants are gone (and the server
 * deletes them with the grants).
 */
export async function openContentRevision<M extends ContentKinds>(kinds: M, record: ContentRevisionRecord, current: ContentHandle): Promise<OpenRevisionResult<M>> {
  const signer = signerOf(record.envelope.sig, record.author?.signingKeys, record.origin, contentRow(current.id, record.revision));
  if (!signer) return { ok: false, revision: record.revision, reason: 'unsigned' };
  if (record.envelope.keyVersion !== current.keyVersion) return { ok: false, revision: record.revision, reason: 'no-key' };
  const ctx: ContentContext = {
    campaignId: current.campaignId,
    contentId: current.id,
    kind: current.kind,
    visibility: record.visibility,
    keyVersion: record.envelope.keyVersion,
    revision: record.revision,
  };
  let raw: unknown;
  try {
    raw = await openContent(current.key, ctx, record.envelope, signer);
  } catch (err) {
    if (err instanceof ContentError) return { ok: false, revision: record.revision, reason: 'damaged' };
    throw err;
  }
  const parsed = parseContentPayload(kinds, current.kind, raw);
  if (!parsed.ok) return { ok: false, revision: record.revision, reason: 'damaged' };
  return { ok: true, revision: record.revision, savedAt: record.savedAt, authorName: record.author?.name ?? null, value: parsed.value, ...markPart(record.envelope.sig, record.origin) };
}
