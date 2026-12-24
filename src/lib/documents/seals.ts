/**
 * Seals of documents (plan 20261221_plan_next_stage/07, phase 2): which are
 * whole, and who broke the others. The server holds the inside of a sealed
 * document back (`campaign_document_seals`); it knows ids, names and times,
 * never what is written.
 */
import { fetchWire } from '../api/client';
import { shared } from '../api/shared';
import { arr, looseObject, nullable, obj, str, type Parser } from '../api/wire';
import { ContentRequestError } from '../campaignContent/client';

export interface DocumentSeal {
  /** campaign_content id of the inside */
  textId: string;
  sealedAt: string;
  /** null while the seal is whole */
  brokenAt: string | null;
  /** User who broke it; null while it is whole or when the account is gone */
  brokenBy: string | null;
}

const sealWire: Parser<DocumentSeal> = obj({ textId: str, sealedAt: str, brokenAt: nullable(str), brokenBy: nullable(str) });

const sealsUrl = (campaignId: string) => `/api/campaigns/${campaignId}/documents`;
const sealError = (status: number, message: string | undefined) => new ContentRequestError(status, message ?? '');

/** Seals of the documents the caller holds; DM roles get all */
export const fetchSeals = (campaignId: string): Promise<readonly DocumentSeal[]> =>
  shared(`seals:${campaignId}`, { campaignId, tables: ['campaign_document_seals', 'campaign_content', 'campaign_members'] }, async () => (await fetchWire(sealsUrl(campaignId), undefined, looseObject({ seals: arr(sealWire) }), sealError)).seals);

const act = async (campaignId: string, action: 'seal' | 'break', textId: string): Promise<DocumentSeal | null> =>
  (await fetchWire(sealsUrl(campaignId), { method: 'POST', body: JSON.stringify({ action, textId }) }, looseObject({ seal: nullable(sealWire) }), sealError)).seal;

/** Seals a document; a whole seal stays as it is. Always before anyone else receives it. */
export const sealDocument = (campaignId: string, textId: string): Promise<DocumentSeal | null> => act(campaignId, 'seal', textId);

/** Breaks the seal; may be repeated safely, the first one counts. null: the document has none. */
export const breakSeal = (campaignId: string, textId: string): Promise<DocumentSeal | null> => act(campaignId, 'break', textId);

export const isWhole = (seal: DocumentSeal | null | undefined): boolean => Boolean(seal && seal.brokenAt === null);
