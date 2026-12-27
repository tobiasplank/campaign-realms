/**
 * Papers on the shelf of a shop (plan 20261221_plan_next_stage/07): whether a
 * paper there is still what customers see, and its three rows sealed for
 * whoever gets it. `public.save_shop_rows` stores them in one step with the
 * rows of the shop and the order, so a paper is never sold twice and never
 * paid for without arriving. Loaded only for shops with papers.
 */
import { sameLook, type PaperLook } from '../campaign/paperLook';
import type { CampaignKeys } from '../campaign/keys';
import { requestContentOutline, sealCampaignContent, type ContentRecipient, type SealedSave } from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import { uuidV7 } from '../crypto/campaignContent';
import type { ShopPaperRows, ShopRow } from '../shops/rowsWire';
import type { ShelfPaper } from '../shops/shop';
import { fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import type { DocumentPayload, DocumentTextPayload, SealColor } from './document';
import { draftOf } from './draft';
import { loadDocuments, saveDocument, type OpenDocument, type OpenRow } from './index';
import { DOCUMENT_CONTENT } from './kinds';
import { receiversOf } from './pass';
import { ownerOf, stepOf, type DocumentPlacePayload } from './place';
import { sealDocument } from './seals';
import { lookOf } from './view';

/** What a page needs to know about the documents behind the papers of a shop */
export interface PaperStore {
  documents: readonly OpenDocument[];
  recipients: WikiRecipients;
  /** Documents that are there, also those this page can't open */
  known: ReadonlySet<string>;
}

export async function loadPaperStore(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<PaperStore> {
  const [documents, recipients, outline] = await Promise.all([loadDocuments(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity), requestContentOutline(campaignId)]);
  return { documents, recipients, known: new Set(outline.filter((row) => row.kind === 'document').map((row) => row.id)) };
}

/** How a document looks on the shelf: its wax is whole there, also before the server holds the seal */
export const shelfLook = (document: Pick<OpenDocument, 'payload' | 'seal'>): PaperLook => ({ ...lookOf(document), ...(document.payload.seal && !document.seal ? { sealed: true } : {}) });

/** The color of a whole seal; null when the paper lies open, also with broken wax */
export const shelfWax = (look: PaperLook): SealColor | null => (look.sealed ? (look.seal ?? 'red') : null);

const holders = ({ record }: Pick<OpenRow<unknown>, 'record'>): string[] =>
  record.visibility === 'selected' ? [...new Set(record.grants.flatMap((grant) => (grant.recipientKind === 'user' && grant.recipientId ? [grant.recipientId] : [])))] : [];

type WholeDocument = OpenDocument & { inside: { state: 'open'; row: OpenRow<DocumentTextPayload> } };
const isOpen = (document: OpenDocument): document is WholeDocument => document.inside.state === 'open';

/** A document only the DM roles have: nobody who plays holds a part of it */
export const isUnheld = (document: OpenDocument): boolean => isOpen(document) && holders(document).length === 0 && holders(document.inside.row).length === 0;

export type ShelfState = { state: 'ready'; document: WholeDocument } | { state: 'changed'; look: PaperLook } | { state: 'gone' } | { state: 'waiting' };

/** Whether a paper can be handed over as the shop shows it */
export function judgeShelf(paper: Pick<ShelfPaper, 'documentId' | 'look'>, { documents, known }: Pick<PaperStore, 'documents' | 'known'>): ShelfState {
  const document = documents.find((entry) => entry.id === paper.documentId);
  if (!document) return { state: known.has(paper.documentId) ? 'waiting' : 'gone' };
  if (!isOpen(document)) return { state: 'waiting' };
  if (!isUnheld(document)) return { state: 'gone' };
  const look = shelfLook(document);
  return sameLook(look, paper.look) ? { state: 'ready', document } : { state: 'changed', look };
}

/** The shelf after a look at a paper that changed: under a new id, so no order books a paper its customer hasn't seen */
export const seenAnew = (paper: ShelfPaper, look: PaperLook): ShelfPaper => ({ ...paper, id: uuidV7(), look });

/** Who has the paper after it moved */
export interface PaperTarget {
  document: WholeDocument;
  /** `c:<character>` or `p:<party>` for its chest; null: back to the DM roles, on the shelf */
  to: string | null;
  receivers: ContentRecipient[];
}

/** The rows a paper is stored with, and their handles once they are */
export interface SealedPaper {
  rows: ShopPaperRows;
  saved: SealedSave[];
}

const rowOf = ({ handle, body }: SealedSave): ShopRow => ({ id: handle.id, ...body });

/** Seals a paper for its new holder; whoever had it before can't open what is stored from now on */
export async function sealPaper(campaignId: string, { document, to, receivers }: PaperTarget, keys: CampaignKeys, identity: Identity): Promise<SealedPaper> {
  const target = receivers.length > 0 ? ({ visibility: 'selected', recipients: receivers } as const) : ({ visibility: 'gm' } as const);
  const { textId } = document.payload;
  const part = (kind: 'document' | 'document_text', payload: DocumentPayload | DocumentTextPayload, previous: OpenRow<unknown>['handle']) =>
    sealCampaignContent(DOCUMENT_CONTENT, { campaignId, kind, payload, previous, rekey: true, ...target, ...(kind === 'document' ? { textId } : {}) }, keys, identity);
  const place: DocumentPlacePayload | null = to === null ? null : { v: 1, documentId: document.id, holder: to, step: stepOf(null, to), from: null };
  const [outside, inside, placed] = await Promise.all([
    part('document', document.payload, document.handle),
    part('document_text', document.inside.row.payload, document.inside.row.handle),
    place && sealCampaignContent(DOCUMENT_CONTENT, { campaignId, kind: 'document_place', payload: place, id: uuidV7(), ...target }, keys, identity),
  ]);
  const drop = [...new Set([document.place?.id, ...document.olderPlaces, document.step?.placeId].filter((id) => id != null))];
  return { rows: { outside: rowOf(outside), inside: rowOf(inside), ...(placed ? { place: rowOf(placed) } : {}), drop }, saved: [outside, inside, ...(placed ? [placed] : [])] };
}

/**
 * Puts the seal of its wax on a paper that goes away: without one on the
 * server, its text would be open to whoever gets it. Right before it is
 * stored; when that fails, a sealed paper on the shelf is what it was before.
 */
export async function closeWax(campaignId: string, targets: readonly PaperTarget[]): Promise<void> {
  for (const { document, to } of targets) if (to !== null && document.payload.seal && !document.seal) await sealDocument(campaignId, document.payload.textId);
}

/** Who gets a paper that goes to a character or a chest; null while they have no key this page trusts */
export const targetOf = (document: WholeDocument, to: string, recipients: WikiRecipients): PaperTarget | null => {
  const receivers = receiversOf(to, recipients);
  return receivers && receivers.length > 0 ? { document, to, receivers } : null;
};

/** A sold paper on its way back to the shelf; null when the customer doesn't hold it alone any more */
export function returnOf(documentId: string, characterId: string, { documents, recipients }: Pick<PaperStore, 'documents' | 'recipients'>): PaperTarget | null {
  const document = documents.find((entry) => entry.id === documentId);
  const customer = ownerOf(characterId, recipients);
  if (!document || !customer || !isOpen(document)) return null;
  const holder = document.place?.payload.holder;
  // The same person may have given it to another character of theirs, or put it into a chest only they are in
  if (holder && holder !== `c:${characterId}`) return null;
  return [holders(document), holders(document.inside.row)].every((users) => users.length === 1 && users[0] === customer) ? { document, to: null, receivers: [] } : null;
}

/** Puts wax on documents nobody has yet or takes it off, as the shop editor says; hidden passages and notes stay */
export async function setSeals(campaignId: string, seals: ReadonlyMap<string, SealColor | null>, keys: CampaignKeys, identity: Identity): Promise<void> {
  const { documents, recipients } = await loadPaperStore(campaignId, keys, identity);
  for (const [id, seal] of seals) {
    const document = documents.find((entry) => entry.id === id);
    const draft = document && isUnheld(document) ? draftOf(document) : null;
    if (!document || !draft || shelfWax(shelfLook(document)) === seal) continue;
    const { seal: _old, ...outside } = draft.outside;
    await saveDocument({ campaignId, ...draft, outside: { ...outside, ...(seal ? { seal } : {}) }, previous: document }, recipients, { isDm: true, keys, identity });
  }
}

/** Bytes a paper takes in a request, about: its texts and three keys for everyone who gets it */
export const paperBytes = ({ document, receivers }: PaperTarget): number => document.record.envelope.ct.length + document.inside.row.record.envelope.ct.length + 60_000 + receivers.length * 3 * 1700;

/** Titles of the documents DM roles can read, for the shelf, orders and the journal of a shop */
export async function loadPaperTitles(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Map<string, string>> {
  const documents = await loadDocuments(campaignId, keys, identity);
  return new Map(documents.flatMap((document) => (isOpen(document) ? [[document.id, document.inside.row.payload.title] as const] : [])));
}
