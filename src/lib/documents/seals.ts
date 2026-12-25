/**
 * What the server notes about documents (plan
 * 20261221_plan_next_stage/07, phases 2 and 3): which seals are whole and who
 * broke the others, and who took the last step with a document. The server
 * holds the inside of a sealed document back (`campaign_document_seals`); it
 * knows ids, names and times, never what is written.
 */
import { fetchWire } from '../api/client';
import { shared } from '../api/shared';
import { arr, int, looseObject, nullable, obj, str, type Parser } from '../api/wire';
import { ContentRequestError } from '../campaignContent/client';
import type { PassBody } from './handover';
import type { DocumentStep } from './place';

export interface DocumentSeal {
  /** campaign_content id of the inside */
  textId: string;
  sealedAt: string;
  /** null while the seal is whole */
  brokenAt: string | null;
  /** User who broke it; null while it is whole or when the account is gone */
  brokenBy: string | null;
}

/** The caller's key of the inside of a sealed document: it can be passed on unopened */
export interface SealedKey {
  textId: string;
  keyVersion: number;
  wrappedKey: string;
}

export interface DocumentNotes {
  seals: readonly DocumentSeal[];
  steps: readonly DocumentStep[];
  sealedKeys: readonly SealedKey[];
}

const sealWire: Parser<DocumentSeal> = obj({ textId: str, sealedAt: str, brokenAt: nullable(str), brokenBy: nullable(str) });
const stepWire: Parser<DocumentStep> = obj({ documentId: str, by: nullable(str), at: str, placeId: nullable(str) });
const sealedKeyWire: Parser<SealedKey> = obj({ textId: str, keyVersion: int, wrappedKey: str });

const documentsUrl = (campaignId: string) => `/api/campaigns/${campaignId}/documents`;
const documentError = (status: number, message: string | undefined) => new ContentRequestError(status, message ?? '');

/** Notes about the documents the caller holds; DM roles get all */
export const fetchDocumentNotes = (campaignId: string): Promise<DocumentNotes> =>
  shared(`document-notes:${campaignId}`, { campaignId, tables: ['campaign_document_seals', 'campaign_document_steps', 'campaign_content', 'campaign_members'] }, () =>
    fetchWire(documentsUrl(campaignId), undefined, looseObject({ seals: arr(sealWire), steps: arr(stepWire), sealedKeys: arr(sealedKeyWire) }), documentError),
  );

const act = async (campaignId: string, action: 'seal' | 'break', textId: string): Promise<DocumentSeal | null> =>
  (await fetchWire(documentsUrl(campaignId), { method: 'POST', body: JSON.stringify({ action, textId }) }, looseObject({ seal: nullable(sealWire) }), documentError)).seal;

/** Seals a document; a whole seal stays as it is. Always before anyone else receives it. */
export const sealDocument = (campaignId: string, textId: string): Promise<DocumentSeal | null> => act(campaignId, 'seal', textId);

/** Breaks the seal; may be repeated safely, the first one counts. null: the document has none. */
export const breakSeal = (campaignId: string, textId: string): Promise<DocumentSeal | null> => act(campaignId, 'break', textId);

export const isWhole = (seal: DocumentSeal | null | undefined): boolean => Boolean(seal && seal.brokenAt === null);

const done = looseObject({});

/** One step of a member: the server moves every key in one transaction, or nothing */
export const requestPass = async (campaignId: string, body: PassBody): Promise<void> => void (await fetchWire(documentsUrl(campaignId), { method: 'POST', body: JSON.stringify({ action: 'pass', ...body }) }, done, documentError));

/** Gives up the caller's own keys of these passages; also when the page closes right after */
export const requestDropPassages = async (campaignId: string, passageIds: readonly string[]): Promise<void> =>
  void (await fetchWire(documentsUrl(campaignId), { method: 'POST', body: JSON.stringify({ action: 'drop-passages', passageIds }), keepalive: true }, done, documentError));
