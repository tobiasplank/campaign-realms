/**
 * Loading, saving, giving and opening documents (plan
 * 20261221_plan_next_stage/07, phase 2). The rows are described in
 * document.ts, the seals in seals.ts, who carries them in place.ts; the steps
 * of members without a DM role are in pass.ts.
 *
 * Order matters wherever others receive something: the inside is stored and
 * sealed before anyone else gets its key, and the outside, which makes a
 * document visible, is shared last. An interrupted step so leaves a document
 * that is not there yet, never one that is open too early. Who gives a
 * document away keeps it until the receivers have it.
 */
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, checkDeletable, deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, saveCampaignContent, type ContentHandle, type ContentRecipient } from '../campaignContent/client';
import { keepAiMark } from '../campaignContent/aiMark';
import { saveWithRetry } from '../campaignContent/library';
import { leavesAlone, saveByRun } from '../campaignContent/runs';
import type { ContentRecord } from '../campaignContent/wire';
import { alignFragments, deleteFragments, loadFragments, saveFragments, type FragmentDraft, type OpenFragment } from '../textFragments';
import { toRecipients } from '../wiki/audience';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import { uuidV7 } from '../crypto/campaignContent';
import type { DocumentPayload, DocumentSecretPayload, DocumentTextPayload } from './document';
import { DOCUMENT_CONTENT } from './kinds';
import { claimedHolder, countsAsPlace, inChest, partyPlayers, stepOf, type DocumentPlacePayload, type DocumentStep } from './place';
import { breakSeal, fetchDocumentNotes, isWhole, sealDocument, type DocumentNotes, type DocumentSeal, type SealedKey } from './seals';
import { holdersOf } from './view';

export interface OpenRow<T> {
  id: string;
  payload: T;
  handle: ContentHandle;
  record: ContentRecord;
}

export type DocumentInside =
  | { state: 'open'; row: OpenRow<DocumentTextPayload>; fragments: OpenFragment[] }
  /** The reader holds the document, the seal is whole */
  | { state: 'sealed' }
  /** Damaged, or without a key yet */
  | { state: 'unreadable' };

export interface OpenDocument extends OpenRow<DocumentPayload> {
  inside: DocumentInside;
  seal: DocumentSeal | null;
  /** DM roles: notes, folder and template mark */
  secret: OpenRow<DocumentSecretPayload> | null;
  /** The newest row that says who carries it, and older ones a step left behind */
  place: OpenRow<DocumentPlacePayload> | null;
  olderPlaces: string[];
  /** Who took the last step; null when none was ever noted */
  step: DocumentStep | null;
  /** The reader's key of an inside that is still sealed */
  sealedKey: SealedKey | null;
}

/** What moves together when a document is handed over or its chest gets other members */
const movedRows = ({ handle, inside, place }: OpenDocument): ContentHandle[] => [handle, ...(inside.state === 'open' ? [inside.row.handle] : []), ...(place ? [place.handle] : [])];

/** Every row a run asks for: also the passages, which it stores one by one, and the part of DM roles */
export const documentRows = (document: OpenDocument): ContentHandle[] => [
  ...movedRows(document),
  ...(document.secret ? [document.secret.handle] : []),
  ...(document.inside.state === 'open' ? document.inside.fragments.map((fragment) => fragment.handle) : []),
];

export interface DocumentRows {
  outsides: OpenRow<DocumentPayload>[];
  insides: OpenRow<DocumentTextPayload>[];
  secrets: OpenRow<DocumentSecretPayload>[];
  places: OpenRow<DocumentPlacePayload>[];
}

/** Puts the rows of each document together. Outside and inside must name each other, so no row can claim the text of another document. */
export function assembleDocuments(rows: DocumentRows, { seals, steps, sealedKeys }: DocumentNotes, fragments: ReadonlyMap<string, OpenFragment[]>): OpenDocument[] {
  const insides = new Map(rows.insides.map((row) => [row.id, row]));
  const sealOf = new Map(seals.map((seal) => [seal.textId, seal]));
  const secrets = new Map(rows.secrets.map((row) => [row.payload.documentId, row]));
  const stepOfDocument = new Map(steps.map((step) => [step.documentId, step]));
  const places = new Map<string, OpenRow<DocumentPlacePayload>[]>();
  for (const row of [...rows.places].sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt))) {
    const { documentId } = row.payload;
    if (countsAsPlace(row, stepOfDocument.get(documentId))) places.set(documentId, [...(places.get(documentId) ?? []), row]);
  }
  return rows.outsides
    .map((outside): OpenDocument => {
      const { textId } = outside.payload;
      const row = insides.get(textId);
      const seal = sealOf.get(textId) ?? null;
      const inside: DocumentInside =
        row && row.payload.documentId === outside.id ? { state: 'open', row, fragments: fragments.get(textId) ?? [] } : { state: !row && isWhole(seal) ? 'sealed' : 'unreadable' };
      const [place = null, ...older] = places.get(outside.id) ?? [];
      return {
        ...outside,
        inside,
        seal,
        secret: secrets.get(outside.id) ?? null,
        place,
        olderPlaces: older.map((entry) => entry.id),
        step: stepOfDocument.get(outside.id) ?? null,
        sealedKey: inside.state === 'sealed' ? (sealedKeys.find((key) => key.textId === textId) ?? null) : null,
      };
    })
    .sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt));
}

const DOCUMENT_ROWS = ['document', 'document_text', 'document_secret', 'document_place'] as const;

/**
 * Documents the reader holds, wrote or, as a DM role, may see; newest first.
 * `onLocked` hears how many are there that this reader can't open: whoever
 * passed them on wrapped a key that opens nothing.
 */
export async function loadDocuments(campaignId: string, keys: CampaignKeys, identity: Identity, onLocked?: (count: number) => void): Promise<OpenDocument[]> {
  const [records, fragments, notes] = await Promise.all([fetchCampaignContent(campaignId, DOCUMENT_ROWS), loadFragments(campaignId, keys, identity), fetchDocumentNotes(campaignId)]);
  const rows: DocumentRows = { outsides: [], insides: [], secrets: [], places: [] };
  let locked = 0;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(DOCUMENT_CONTENT, record, keys, identity).catch(() => null);
      if (!opened?.ok) {
        if (record.kind === 'document') locked++;
        return;
      }
      const { value, handle } = opened;
      if (value.kind === 'document') rows.outsides.push({ id: record.id, payload: value.payload, handle, record });
      else if (value.kind === 'document_text') rows.insides.push({ id: record.id, payload: value.payload, handle, record });
      else if (value.kind === 'document_secret') rows.secrets.push({ id: record.id, payload: value.payload, handle, record });
      else rows.places.push({ id: record.id, payload: value.payload, handle, record });
    }),
  );
  onLocked?.(locked);
  return assembleDocuments(rows, notes, fragments);
}

/** Who saves: a DM role, or a player who writes for themselves */
export interface DocumentWriter {
  isDm: boolean;
  keys: CampaignKeys;
  identity: Identity;
}

export interface SaveDocumentInput {
  campaignId: string;
  outside: Omit<DocumentPayload, 'v' | 'textId'>;
  inside: Omit<DocumentTextPayload, 'v' | 'documentId'>;
  /** DM roles; players have no notes */
  secret: Omit<DocumentSecretPayload, 'v' | 'documentId'> | null;
  /** Secret passages of the pages (DM roles) */
  fragments: FragmentDraft[];
  previous: OpenDocument | null;
}

/** All pages as one text, for the passages in them */
const pagesText = (text: Pick<DocumentTextPayload, 'pages'>): string => text.pages.join('\n');

type SecretInput = Omit<DocumentSecretPayload, 'v' | 'documentId'>;

/** Notes, folder and template mark, when they changed; a document without any has no such row */
async function saveSecret(campaignId: string, documentId: string, input: SecretInput, stored: OpenRow<DocumentSecretPayload> | null, keys: CampaignKeys, identity: Identity): Promise<void> {
  const secret: DocumentSecretPayload = { ...input, v: 1, documentId };
  const empty = !secret.notes.trim() && !secret.folder.trim() && !secret.template;
  if (stored ? JSON.stringify(stored.payload) === JSON.stringify(secret) : empty) return;
  await saveWithRetry(() => saveCampaignContent(DOCUMENT_CONTENT, { campaignId, kind: 'document_secret', visibility: 'gm', payload: secret, ...(stored ? { previous: stored.handle } : { id: uuidV7() }) }, keys, identity));
}

/** DM roles: puts a document into a folder ('' takes it out); its text and holders stay as they are */
export const saveFolder = (campaignId: string, document: OpenDocument, folder: string, keys: CampaignKeys, identity: Identity): Promise<void> => {
  const { notes = '', template } = document.secret?.payload ?? {};
  return saveSecret(campaignId, document.id, { notes, folder: folder.trim(), ...(template ? { template } : {}) }, document.secret, keys, identity);
};

/**
 * Stores a document. Who receives it doesn't change: a new one belongs to its
 * writer (DM roles: to all of them) until `giveDocument`. Returns its id.
 */
export async function saveDocument(input: SaveDocumentInput, recipients: WikiRecipients | null, writer: DocumentWriter): Promise<string> {
  const { campaignId, previous } = input;
  const { keys, identity } = writer;
  if (previous && previous.inside.state !== 'open') throw new Error('document-not-open');
  const before = previous?.inside.state === 'open' ? previous.inside : null;
  const id = previous?.id ?? uuidV7();
  const textId = previous?.payload.textId ?? uuidV7();
  const forWriter: { visibility: 'gm' } | { visibility: 'selected'; recipients: ContentRecipient[] } = writer.isDm ? { visibility: 'gm' } : { visibility: 'selected', recipients: [{ userId: identity.userId, publicKeys: identity.publicKeys }] };
  const target = (row: OpenRow<unknown> | null | undefined, newId: string) => (row ? { visibility: row.record.visibility, previous: row.handle } : { ...forWriter, id: newId });

  // New wax is a whole seal; taking the wax off opens the document
  let whole = isWhole(previous?.seal);
  const sealing = Boolean(input.outside.seal) && !whole && (!previous?.seal || !previous.payload.seal);
  // Holders have the key already: they must not receive the new text before its seal. Should the text then
  // fail to save, the document stays closed, and saving again goes on from there.
  if (sealing && before) await sealDocument(campaignId, textId);

  const inside: DocumentTextPayload = keepAiMark({ ...input.inside, v: 1, documentId: id }, before?.row.payload);
  await saveWithRetry(() => saveCampaignContent(DOCUMENT_CONTENT, { campaignId, kind: 'document_text', payload: inside, ...target(before?.row, textId) }, keys, identity));

  if (sealing) {
    // A new inside must exist before it can be sealed; nobody else has its key yet
    if (!before) await sealDocument(campaignId, textId);
    whole = true;
  } else if (!input.outside.seal && whole) {
    // Last, so holders read the new text, never the one it replaces
    await breakSeal(campaignId, textId);
    whole = false;
  }

  if (writer.isDm && recipients && (input.fragments.length > 0 || (before?.fragments.length ?? 0) > 0)) {
    // Passages of a sealed document wait with the DM roles, like its text
    await saveFragments(campaignId, textId, pagesText(inside), input.fragments, before?.fragments ?? [], recipients, keys, identity, whole ? 'gm' : undefined, [], previous ? passageReaders(previous) : []);
  }

  if (writer.isDm && input.secret) await saveSecret(campaignId, id, input.secret, previous?.secret ?? null, keys, identity);

  const outside: DocumentPayload = keepAiMark({ ...input.outside, v: 1, textId }, previous?.payload);
  if (!previous || JSON.stringify(previous.payload) !== JSON.stringify(outside)) {
    await saveWithRetry(() => saveCampaignContent(DOCUMENT_CONTENT, { campaignId, kind: 'document', textId, payload: outside, ...target(previous, id) }, keys, identity));
  }
  return id;
}

/** Players holding a key of the row's current version */
const holderIds = (record: ContentRecord): string[] => (record.visibility === 'selected' ? record.grants.flatMap((grant) => (grant.recipientKind === 'user' && grant.recipientId ? [grant.recipientId] : [])) : []);

const sameUsers = (a: readonly string[], b: readonly string[]): boolean => new Set(a).size === new Set(b).size && a.every((id) => b.includes(id));

/** Who may read the passages meant for them: players who hold both parts. While a document moves that is nobody who only has one of them. */
const passageReaders = (document: OpenDocument): string[] => {
  if (document.inside.state !== 'open') return [];
  const outside = holderIds(document.record);
  return holderIds(document.inside.row.record).filter((id) => outside.includes(id));
};

/** Brings the passages of a document in line with its seal and its holders; writes only what differs */
async function alignPassages(campaignId: string, document: OpenDocument, holders: readonly string[], whole: boolean, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (document.inside.state !== 'open' || document.inside.fragments.length === 0) return;
  const { row, fragments } = document.inside;
  await alignFragments(campaignId, row.id, pagesText(row.payload), fragments, recipients, keys, identity, whole ? 'gm' : undefined, holders);
}

/** Whether anyone behind an audience key can receive a document now: a party without players can't */
export const canReceive = (audience: string, recipients: WikiRecipients): boolean => audiencePlan(audience, recipients, null).visibility === 'selected';

/** Stores who carries a document from now on. Without a `previous` row it is a new one, so nothing piles up that tells where the document was. */
async function savePlace(campaignId: string, payload: DocumentPlacePayload, to: ContentRecipient[], previous: ContentHandle | null, keys: CampaignKeys, identity: Identity): Promise<void> {
  const target = to.length > 0 ? ({ visibility: 'selected', recipients: to } as const) : ({ visibility: 'gm' } as const);
  await saveWithRetry(() => saveCampaignContent(DOCUMENT_CONTENT, { campaignId, kind: 'document_place', payload, ...target, ...(previous ? { previous, rekey: true } : { id: uuidV7() }) }, keys, identity));
}

/** The row of the last step too: one that names another document counts nowhere, and would stay for good */
const placeIds = (document: OpenDocument): string[] => [...new Set([document.place?.id, ...document.olderPlaces, document.step?.placeId].filter((id) => id != null))];

/** Rows of steps before the last one: they mean nothing any more */
async function dropPlaces(campaignId: string, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    // Gone already: a step of a member or another DM page was faster
    await deleteCampaignContent(campaignId, id).catch((err: unknown) => {
      if (!(err instanceof ContentRequestError) || err.status !== 404) throw err;
    });
  }
}

/**
 * DM roles: gives a document (`shareDocument`) and notes who carries it. The
 * place always changes first: a DM page that looks after the chests follows
 * it, so an old one could bring the document back. `from`: the person of the
 * world in whose name it comes, one the receivers can read about.
 */
export async function giveDocument(campaignId: string, document: OpenDocument, audience: string, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity, from: `w:${string}` | null = null): Promise<number> {
  if (document.inside.state !== 'open') throw new Error('document-not-open');
  if (audience !== 'gm' && !canReceive(audience, recipients)) throw new Error('nobody-to-receive');
  const holder = audience === 'gm' || audience.includes(' ') ? null : audience;
  if (!holder) {
    await dropPlaces(campaignId, placeIds(document));
    return shareDocument(campaignId, document, audience, recipients, keys, identity);
  }
  const same = document.place?.payload.holder === holder ? document.place : null;
  const plan = audiencePlan(audience, recipients, same?.record ?? null);
  // The same holder with other people behind it: the row of the last step stays
  if (plan.stale) await savePlace(campaignId, same?.payload ?? { v: 1, documentId: document.id, holder, step: stepOf(null, holder), from }, plan.recipients, same?.handle ?? null, keys, identity);
  const stored = await shareDocument(campaignId, document, audience, recipients, keys, identity);
  // The document has arrived: what is left goes with the next look (`reconcileDocuments`)
  await dropPlaces(campaignId, same ? document.olderPlaces : placeIds(document)).catch((err: unknown) => console.error('[documents] Clearing old places failed:', err));
  return stored;
}

/**
 * DM roles: brings a document to the players of an audience (`p:` parties,
 * `c:` characters; 'gm' takes it back). Whoever is not in it can't read it any
 * more, the writer included (D20), and its passages follow. Returns how many
 * rows of the document were stored.
 */
async function shareDocument(campaignId: string, document: OpenDocument, audience: string, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity): Promise<number> {
  if (document.inside.state !== 'open') throw new Error('document-not-open');
  // Wax without a seal on the server would hand the text over openly
  const sealing = Boolean(document.payload.seal) && !document.seal;
  if (sealing) await sealDocument(campaignId, document.payload.textId);
  const { row } = document.inside;
  let stored = 0;
  const share = async (kind: 'document' | 'document_text', payload: DocumentPayload | DocumentTextPayload, previous: ContentHandle, visibility: 'gm' | 'selected', to: ContentRecipient[]): Promise<ContentHandle> => {
    const handle = await saveWithRetry(() => saveCampaignContent(DOCUMENT_CONTENT, { campaignId, kind, visibility, payload, previous, rekey: true, ...(kind === 'document' ? { textId: document.payload.textId } : {}), ...(visibility === 'selected' ? { recipients: to } : {}) }, keys, identity));
    stored++;
    return handle;
  };
  const inside = audiencePlan(audience, recipients, row.record);
  const outside = audiencePlan(audience, recipients, document.record);
  const shareOutside = async () => void (outside.stale && (await share('document', document.payload, document.handle, outside.visibility, outside.recipients)));

  // The document has arrived either way: should this fail, `reconcileDocuments` goes on
  const sharePassages = (to: readonly ContentRecipient[]) =>
    alignPassages(campaignId, document, to.map((recipient) => recipient.userId), sealing || isWhole(document.seal), recipients, keys, identity).catch((err: unknown) => console.error('[documents] Handing on the passages failed:', err));

  if (audience === 'gm') {
    // Taking back: what makes it visible goes first
    await shareOutside();
    if (inside.stale) await share('document_text', row.payload, row.handle, inside.visibility, inside.recipients);
    await sharePassages([]);
    return stored;
  }
  // While the outside moves, the former holders keep the key of the inside: a step that fails takes nothing from anyone
  const receivers = new Set(inside.recipients.map((recipient) => recipient.userId));
  const holders = holderIds(row.record);
  const leaving = toRecipients(holders.filter((id) => !receivers.has(id)), recipients.publicKeys);
  let handle = row.handle;
  const arrived = [...receivers].every((id) => holders.includes(id));
  if (leaving.length > 0 && !arrived) handle = await share('document_text', row.payload, handle, 'selected', [...inside.recipients, ...leaving]);
  else if (leaving.length === 0 && inside.stale) await share('document_text', row.payload, handle, inside.visibility, inside.recipients);
  await shareOutside();
  if (leaving.length > 0) await share('document_text', row.payload, handle, inside.visibility, inside.recipients);
  await sharePassages(inside.recipients);
  return stored;
}

const KEPT_ROWS = ['document', 'document_text', 'document_place'] as const;

/**
 * DM roles (`AudienceAutomat`): documents get a new key once a holder left the
 * campaign or passed them on (`rekeyRequired`), for those who still hold them;
 * without any they go back to the DM roles. Returns how many rows were stored.
 * A document that can't be stored now never keeps the others waiting: one that
 * a member built by hand would otherwise leave every former holder their keys.
 */
export async function reconcileDocumentKeys(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const due = new Set((await fetchContentOutline(campaignId)).filter((row) => (KEPT_ROWS as readonly string[]).includes(row.kind) && row.rekeyRequired).map((row) => row.id));
  if (due.size === 0) return 0;
  const [records, { publicKeys }] = await Promise.all([fetchCampaignContent(campaignId, KEPT_ROWS), fetchWikiRecipients(campaignId, identity)]);
  // The server takes a DM role's word for which inside belongs to an outside, so only when both name each other
  const pairOf = async (documentId: string, textId: string): Promise<{ textId: string } | null> => {
    const inside = records.find((record) => record.id === textId);
    const opened = inside && (await openCampaignContent(DOCUMENT_CONTENT, inside, keys, identity).catch(() => null));
    return opened?.ok && opened.value.kind === 'document_text' && opened.value.payload.documentId === documentId ? { textId } : null;
  };
  let stored = 0;
  for (const record of records) {
    if (!due.has(record.id) || !record.rekeyRequired) continue;
    const opened = await openCampaignContent(DOCUMENT_CONTENT, record, keys, identity).catch(() => null);
    if (!opened?.ok) continue;
    const holders = holderIds(record);
    const to = toRecipients(holders, publicKeys);
    // A holder whose changed key nobody has confirmed yet would lose the document for good: later
    if (to.length < new Set(holders).size) continue;
    const pair = opened.value.kind === 'document' ? await pairOf(record.id, opened.value.payload.textId) : null;
    try {
      const done = await saveByRun(DOCUMENT_CONTENT, { campaignId, kind: opened.value.kind, visibility: to.length > 0 ? 'selected' : 'gm', payload: opened.value.payload, previous: opened.handle, rekey: true, ...(pair ?? {}), ...(to.length > 0 ? { recipients: to } : {}) }, keys, identity);
      if (done) stored++;
    } catch (err) {
      console.error('[documents] A new key for a document failed:', err instanceof ContentRequestError ? err.status : 'unknown');
    }
  }
  return stored;
}

/** Players only delete own documents nobody else has received; the server refuses the rest */
export async function deleteDocument(campaignId: string, document: OpenDocument): Promise<void> {
  await checkDeletable(campaignId, [document.id, ...(document.inside.state === 'open' ? [document.payload.textId] : []), ...(document.secret ? [document.secret.id] : [])]);
  if (document.inside.state === 'open') await deleteFragments(campaignId, document.inside.fragments);
  if (document.secret) await deleteCampaignContent(campaignId, document.secret.id);
  await dropPlaces(campaignId, placeIds(document));
  // The seal goes with the inside; the outside stays to the end, so a failed step can be repeated
  if (document.inside.state === 'open') await deleteCampaignContent(campaignId, document.payload.textId);
  await deleteCampaignContent(campaignId, document.id);
}

/** Documents whose parts are not with the same players: giving broke off, or is still running */
export const halfGiven = (documents: readonly OpenDocument[]): OpenDocument[] =>
  documents.filter((document) => document.inside.state === 'open' && !sameUsers(holderIds(document.record), holderIds(document.inside.row.record)));

/** Giving takes seconds, a minute at most with its repeats: what is older has broken off */
export const GIVING_MS = 5 * 60_000;

/**
 * Keeps the place of a document true: rows of earlier steps go, what lies in
 * a chest follows the members of the party, and a document a whole party got
 * before there were places lies in its chest from now on. False: later.
 */
async function keepPlace(campaignId: string, document: OpenDocument, recipients: WikiRecipients, keys: CampaignKeys, identity: Identity, now: number): Promise<boolean> {
  await dropPlaces(campaignId, document.olderPlaces);
  const { place, record, step } = document;
  const rows = movedRows(document);
  const holders = holderIds(record);
  const known = (users: Iterable<string>) => {
    const list = [...users];
    return toRecipients(list, recipients.publicKeys).length === list.length;
  };
  if (!place) {
    const [party] = holdersOf(document, recipients).parties;
    if (party && known(holders) && rows.every(mayUse)) await savePlace(campaignId, { v: 1, documentId: document.id, holder: `p:${party}`, step: 'stored', from: null }, toRecipients(holders, recipients.publicKeys), null, keys, identity);
    return true;
  }
  const { holder } = place.payload;
  if (!holder || !inChest(holder)) return true;
  // Another Dungeon Master is just giving it: the place comes first, the document follows
  const giving = step?.placeId !== place.id && Date.parse(place.record.createdAt) > Date.parse(record.updatedAt);
  if (giving && now - Date.parse(place.record.createdAt) < GIVING_MS) return false;
  // Nobody holds it: the party had no players for a while. A claim that doesn't fit its holders is no reason to hand it out.
  if (holders.length > 0 && !claimedHolder(place.payload, new Set(holders), recipients)) return true;
  const players = partyPlayers(holder.slice(2), recipients);
  if (sameUsers([...players], holders)) return true;
  if (!rows.every(mayUse)) {
    // Nobody stands for it: who left the party loses it, who joined gets it once a DM has confirmed it
    const next = players.size > 0 ? ({ visibility: 'selected', recipients: [...players].map((userId) => ({ userId })) } as const) : ({ visibility: 'gm' } as const);
    for (const row of rows) await leavesAlone(rows, row, next);
    return true;
  }
  // A member whose changed key nobody has confirmed would lose the document for good: later
  if (!known(players)) return false;
  if (players.size > 0) {
    await giveDocument(campaignId, document, holder, recipients, keys, identity);
    return true;
  }
  // No player is left in the party: it stays in the chest, out of everyone's reach
  await shareDocument(campaignId, document, 'gm', recipients, keys, identity);
  await savePlace(campaignId, place.payload, [], place.handle, keys, identity);
  return true;
}

/**
 * DM roles (`AudienceAutomat`): ends what an interrupted `giveDocument` left
 * behind, lets documents in a party's chest follow its members, and brings
 * passages in line with seals and holders. The outside
 * decides who has a document, because it makes it visible; whoever else still
 * holds the key of the inside loses it. Without passages the documents are
 * loaded only with `check`. Returns whether nothing is left to do.
 */
export async function reconcileDocuments(campaignId: string, keys: CampaignKeys, identity: Identity, check: boolean, now = Date.now()): Promise<boolean> {
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'document_text')) return true;
  if (!check && !outline.some((row) => row.kind === 'text_fragment')) return true;
  const documents = await loadDocuments(campaignId, keys, identity);
  const half = halfGiven(documents);
  const withPassages = documents.filter((document) => document.inside.state === 'open' && document.inside.fragments.length > 0);
  const placed = documents.filter((document) => document.inside.state === 'open' && !half.includes(document) && (document.place !== null || holderIds(document.record).length > 1));
  if (half.length === 0 && withPassages.length === 0 && placed.length === 0) return true;
  const recipients = await fetchWikiRecipients(campaignId, identity);
  let done = true;
  // One document that can't be stored now must not keep the others waiting
  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err) {
      console.error('[documents] Looking after a document failed:', err);
      done = false;
    }
  };
  for (const document of half) {
    if (document.inside.state !== 'open') continue;
    const { row } = document.inside;
    const holders = holderIds(document.record);
    const to = toRecipients(holders, recipients.publicKeys);
    const changed = Math.max(Date.parse(document.record.updatedAt), Date.parse(row.record.updatedAt));
    // Still on its way, or a holder whose changed key nobody has confirmed yet: later
    if (now - changed < GIVING_MS || to.length < new Set(holders).size) {
      done = false;
      continue;
    }
    await attempt(() =>
      saveByRun(DOCUMENT_CONTENT, { campaignId, kind: 'document_text', visibility: to.length > 0 ? 'selected' : 'gm', payload: row.payload, previous: row.handle, rekey: true, ...(to.length > 0 ? { recipients: to } : {}) }, keys, identity),
    );
  }
  for (const document of placed) await attempt(async () => {
    if (!(await keepPlace(campaignId, document, recipients, keys, identity, now))) done = false;
  });
  for (const document of withPassages) await attempt(() => alignPassages(campaignId, document, passageReaders(document), isWhole(document.seal), recipients, keys, identity));
  return done;
}

/**
 * Characters, parties and keys for giving and passing on. Characters the page
 * knows as the member's own belong in the list even when the server doesn't
 * name them (one created since), or a paper could not say which of them
 * carries it.
 */
export async function fetchDocumentRecipients(campaignId: string, identity: Identity, ownCharacterIds: readonly string[] = []): Promise<WikiRecipients> {
  const people = await fetchWikiRecipients(campaignId, identity);
  const missing = ownCharacterIds.filter((id) => !people.characters.some((entry) => entry.characterId === id));
  return {
    ...people,
    characters: [...people.characters, ...missing.map((characterId) => ({ characterId, ownerId: identity.userId }))],
    publicKeys: people.publicKeys.some((entry) => entry.userId === identity.userId) ? people.publicKeys : [...people.publicKeys, { userId: identity.userId, publicKeys: identity.publicKeys }],
  };
}

export { breakSeal, isWhole, type DocumentSeal } from './seals';
