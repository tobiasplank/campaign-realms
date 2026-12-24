/**
 * Kinds of campaign content documents enter (campaignContent/registry.ts).
 */
import { strict, type ContentKinds } from '../campaignContent/registry';
import { parseDocument, parseDocumentSecret, parseDocumentText } from './document';

export const DOCUMENT_CONTENT = {
  document: strict(parseDocument),
  document_text: strict(parseDocumentText),
  document_secret: strict(parseDocumentSecret),
} as const satisfies ContentKinds;
