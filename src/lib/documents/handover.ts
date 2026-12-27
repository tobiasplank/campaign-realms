/**
 * Transport format of a step with a document (plan
 * 20261221_plan_next_stage/07, phase 3): what the browser sends to
 * `POST /api/campaigns/<id>/documents` and what the database function
 * `pass_campaign_document` gets. Shared by browser and server, so it only
 * checks shapes.
 */
import { base64ByteLength, base64ToBytea } from '../characters/wire';
import { parseGrantInputs, type ContentGrantInput } from '../campaignContent/wire';
import { parseContentEnvelope, type ContentEnvelope } from '../crypto/campaignContent';
import { isUuid, objectWith } from '../validate';

/** Most people one step can hand a document to; the function has the same limit */
export const RECEIVERS_MAX = 60;
/** A place is always padded to this size, so its length tells nothing */
export const PLACE_BYTES = 1024;
/** Keys of the passages a page may hold of one document */
export const PASSAGES_MAX = 200;

export interface PassBody {
  documentId: string;
  documentKeyVersion: number;
  textId: string;
  textKeyVersion: number;
  place: { id: string; envelope: ContentEnvelope };
  /** Everyone who holds it afterwards; empty burns it */
  receivers: string[];
  /** Keys for them of the outside, the inside and the new place */
  grants: { document: ContentGrantInput[]; text: ContentGrantInput[]; place: ContentGrantInput[] };
}

const isVersion = (value: unknown): value is number => Number.isInteger(value) && Number(value) > 0;

const idList = (value: unknown, max: number): string[] | null => (Array.isArray(value) && value.length <= max && value.every(isUuid) && new Set(value).size === value.length ? value : null);

export function parsePassBody(value: unknown): PassBody | null {
  const body = objectWith(value, ['action', 'documentId', 'documentKeyVersion', 'textId', 'textKeyVersion', 'place', 'receivers', 'grants']);
  const place = objectWith(body?.place, ['id', 'envelope']);
  const grants = objectWith(body?.grants, ['document', 'text', 'place']);
  if (!body || !place || !grants) return null;
  const { documentId, documentKeyVersion, textId, textKeyVersion } = body;
  const receivers = idList(body.receivers, RECEIVERS_MAX);
  const envelope = parseContentEnvelope(place.envelope);
  const [ofDocument, ofText, ofPlace] = [grants.document, grants.text, grants.place].map(parseGrantInputs);
  if (!isUuid(documentId) || !isUuid(textId) || !isUuid(place.id) || !isVersion(documentKeyVersion) || !isVersion(textKeyVersion)) return null;
  if (!receivers || !envelope || envelope.keyVersion !== 1 || envelope.revision !== 1 || base64ByteLength(envelope.ct, PLACE_BYTES) !== PLACE_BYTES) return null;
  if (!ofDocument || !ofText || !ofPlace) return null;
  return { documentId, documentKeyVersion, textId, textKeyVersion, place: { id: place.id, envelope }, receivers, grants: { document: ofDocument, text: ofText, place: ofPlace } };
}

/** Arguments of public.pass_campaign_document */
export function toPassArgs(campaignId: string, body: PassBody) {
  const { place, grants } = body;
  const named = (contentId: string, list: readonly ContentGrantInput[]) => list.map((grant) => ({ contentId, ...grant }));
  return {
    p_campaign_id: campaignId,
    p_document_id: body.documentId,
    p_document_key_version: body.documentKeyVersion,
    p_text_id: body.textId,
    p_text_key_version: body.textKeyVersion,
    p_place_id: place.id,
    p_place_iv: base64ToBytea(place.envelope.iv),
    p_place_ciphertext: base64ToBytea(place.envelope.ct),
    p_place_signature: base64ToBytea(place.envelope.sig),
    p_receivers: body.receivers,
    p_grants: [...named(body.documentId, grants.document), ...named(body.textId, grants.text), ...named(place.id, grants.place)],
  };
}

/** One paper of a trade and the step that hands it over, as a DM page sends it with its check */
export interface PaperStep {
  paperId: string;
  /** What the page compared with the label: the server refuses when either changed meanwhile */
  documentRevision: number;
  sealed: boolean;
  step: PassBody;
}

export function parsePaperSteps(value: unknown): PaperStep[] | null {
  // Five papers on each side at most, as in the database
  if (!Array.isArray(value) || value.length === 0 || value.length > 10) return null;
  const steps = value.map((entry): PaperStep | null => {
    const item = objectWith(entry, ['paperId', 'documentRevision', 'sealed', 'step']);
    const step = parsePassBody(item?.step);
    return item && step && isUuid(item.paperId) && isVersion(item.documentRevision) && typeof item.sealed === 'boolean' ? { paperId: item.paperId, documentRevision: item.documentRevision, sealed: item.sealed, step } : null;
  });
  return steps.every((step) => step !== null) ? steps : null;
}

/** `p_papers` of public.check_inventory_transfer */
export const toPaperSteps = (steps: readonly PaperStep[]) =>
  steps.map(({ paperId, documentRevision, sealed, step }) => {
    const { place, grants, receivers, documentId, documentKeyVersion, textId, textKeyVersion } = step;
    const named = (contentId: string, list: readonly ContentGrantInput[]) => list.map((grant) => ({ contentId, ...grant }));
    return {
      paperId,
      documentRevision,
      sealed,
      step: {
        documentId,
        documentKeyVersion,
        textId,
        textKeyVersion,
        placeId: place.id,
        iv: place.envelope.iv,
        ciphertext: place.envelope.ct,
        signature: place.envelope.sig,
        receivers,
        grants: [...named(documentId, grants.document), ...named(textId, grants.text), ...named(place.id, grants.place)],
      },
    };
  });

/** Ids of the passages whose keys the caller gives up */
export const parsePassageIds = (value: unknown): string[] | null => idList(value, PASSAGES_MAX);
