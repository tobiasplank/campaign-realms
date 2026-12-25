/**
 * Kinds of campaign content documents enter (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseDocument, parseDocumentSecret, parseDocumentText } from './document';
import { parseDocumentPlace } from './place';

export const DOCUMENT_CONTENT = {
  document: strict(parseDocument),
  document_text: strict(parseDocumentText),
  document_secret: strict(parseDocumentSecret),
  document_place: strict(parseDocumentPlace),
} as const satisfies ContentKinds;
