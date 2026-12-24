/**
 * Documents (plan 20261221_plan_next_stage/07, phase 2): letters, deeds,
 * pictures and other papers a character can hold. One document is up to
 * three rows of campaign content, so that nobody receives more than they may
 * read:
 *
 * - 'document', the outside: kind of paper, wear, seal and what is written on
 *   the envelope. Everyone who holds the document reads it.
 * - 'document_text', the inside: title, pages, signature, picture. While the
 *   seal is whole the server hands its ciphertext only to DM roles and its
 *   author (`campaign_document_seals`), although the holder has the key and
 *   can pass the document on unopened. So nothing from the inside may ever be
 *   copied to the outside.
 * - 'document_secret', always 'gm': DM notes, folder and template mark.
 */
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';
import { parseQuestImage } from '../quests/quest';
import { parseVeilHints, type VeilHints } from '../textFragments/fragment';
import { hasOnly, isObject, isOneOf, isUuid } from '../validate';

export const DOCUMENT_VERSION = 1;

/** The first five look like the papers of quests */
export const DOCUMENT_KINDS = ['letter', 'note', 'notice', 'wanted', 'charter', 'deed', 'page', 'receipt', 'picture'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_WEARS = ['worn', 'burnt', 'wet', 'torn'] as const;
export type DocumentWear = (typeof DOCUMENT_WEARS)[number];

/** Handwriting; missing: the one that belongs to the kind of paper */
export const DOCUMENT_HANDS = ['print', 'fine', 'plain', 'ornate'] as const;
export type DocumentHand = (typeof DOCUMENT_HANDS)[number];

/** Missing: the dark brown of the papers */
export const DOCUMENT_INKS = ['blue', 'red', 'green'] as const;
export type DocumentInk = (typeof DOCUMENT_INKS)[number];

export const SEAL_COLORS = ['red', 'blue', 'green', 'black'] as const;
export type SealColor = (typeof SEAL_COLORS)[number];

export const DOCUMENT_LIMITS = {
  cover: 120,
  title: 200,
  pages: 20,
  page: 8000,
  /** All pages together, so a document fits the size limit of its row */
  text: 40000,
  sign: 120,
  signatures: 4,
  lines: 40,
  line: 120,
  amount: 40,
  readers: 100,
  notes: 20000,
  folder: 60,
} as const;

/** The outside, readable for everyone who holds the document */
export interface DocumentPayload {
  v: 1;
  kind: DocumentKind;
  /** Written on the outside; '' shows only the kind of paper. Never the title. */
  cover: string;
  /** campaign_content id of the inside */
  textId: string;
  wear?: DocumentWear;
  /** Color of the wax; whether the seal is broken stands in `campaign_document_seals` */
  seal?: SealColor;
  ai?: AiMarked['ai'];
}

/** A line for a signature: who signs, as what; a missing name leaves it empty */
export interface DocumentSignature {
  name: string;
  role: string;
}

/** One line of a receipt or list */
export interface DocumentLine {
  text: string;
  amount: string;
}

/** An encrypted upload; `ink` draws it as ink on the paper */
export interface DocumentImage {
  path: string;
  key: string;
  ink: boolean;
}

/** The inside */
export interface DocumentTextPayload {
  v: 1;
  /** campaign_content id of the outside */
  documentId: string;
  title: string;
  /** Texts with mentions and veil tokens (src/lib/textFragments) */
  pages: string[];
  sign?: string;
  signatures?: DocumentSignature[];
  lines?: DocumentLine[];
  /** Last line of a receipt; written by hand, never added up */
  sum?: string;
  image?: DocumentImage;
  hand?: DocumentHand;
  ink?: DocumentInk;
  /** Hints of veiled passages in the pages */
  veils?: VeilHints;
  /**
   * "Must be deciphered": no plain text except for these characters. An aid
   * for play, not a protection: whoever sees the writing has received its text.
   */
  puzzle?: { plainFor: string[] };
  /** Written off by hand from another document */
  copy?: true;
  ai?: AiMarked['ai'];
}

export interface DocumentSecretPayload {
  v: 1;
  documentId: string;
  notes: string;
  /** '' for none */
  folder: string;
  template?: true;
}

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim().length <= max ? value.trim() : null);

/** A list whose entries all parse, or null */
function listOf<T>(value: unknown, max: number, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const result: T[] = [];
  for (const item of value) {
    const parsed = parse(item);
    if (parsed === null) return null;
    result.push(parsed);
  }
  return result;
}

export function parseDocument(value: unknown): DocumentPayload | null {
  if (!isObject(value) || value.v !== DOCUMENT_VERSION || !hasOnly(value, ['v', 'kind', 'cover', 'textId', 'wear', 'seal', 'ai'])) return null;
  const { kind, textId, wear, seal } = value;
  const cover = text(value.cover, DOCUMENT_LIMITS.cover);
  const mark = readAiMark(value.ai);
  if (!isOneOf(DOCUMENT_KINDS, kind) || cover === null || !isUuid(textId) || !mark) return null;
  if (wear !== undefined && !isOneOf(DOCUMENT_WEARS, wear)) return null;
  if (seal !== undefined && !isOneOf(SEAL_COLORS, seal)) return null;
  return { v: DOCUMENT_VERSION, kind, cover, textId: textId.toLowerCase(), ...(wear ? { wear } : {}), ...(seal ? { seal } : {}), ...mark };
}

function parseSignature(value: unknown): DocumentSignature | null {
  if (!isObject(value) || !hasOnly(value, ['name', 'role'])) return null;
  const name = text(value.name, DOCUMENT_LIMITS.sign);
  const role = text(value.role, DOCUMENT_LIMITS.sign);
  return name === null || role === null || (!name && !role) ? null : { name, role };
}

function parseLine(value: unknown): DocumentLine | null {
  if (!isObject(value) || !hasOnly(value, ['text', 'amount'])) return null;
  const line = text(value.text, DOCUMENT_LIMITS.line);
  const amount = text(value.amount, DOCUMENT_LIMITS.amount);
  return !line || amount === null ? null : { text: line, amount };
}

function parseImage(value: unknown): DocumentImage | null {
  if (!isObject(value) || !hasOnly(value, ['path', 'key', 'ink'])) return null;
  const image = parseQuestImage({ ...value, source: 'upload' });
  return image?.source === 'upload' ? { path: image.path, key: image.key, ink: image.ink } : null;
}

const TEXT_KEYS = ['v', 'documentId', 'title', 'pages', 'sign', 'signatures', 'lines', 'sum', 'image', 'hand', 'ink', 'veils', 'puzzle', 'copy', 'ai'];

export function parseDocumentText(value: unknown): DocumentTextPayload | null {
  if (!isObject(value) || value.v !== DOCUMENT_VERSION || !hasOnly(value, TEXT_KEYS)) return null;
  const { documentId, hand, ink } = value;
  const title = text(value.title, DOCUMENT_LIMITS.title);
  const pages = listOf(value.pages, DOCUMENT_LIMITS.pages, (page) => text(page, DOCUMENT_LIMITS.page));
  if (!isUuid(documentId) || !title || !pages || pages.length === 0) return null;
  if (pages.reduce((sum, page) => sum + page.length, 0) > DOCUMENT_LIMITS.text) return null;

  const sign = value.sign === undefined ? '' : text(value.sign, DOCUMENT_LIMITS.sign);
  const sum = value.sum === undefined ? '' : text(value.sum, DOCUMENT_LIMITS.amount);
  const signatures = value.signatures === undefined ? [] : listOf(value.signatures, DOCUMENT_LIMITS.signatures, parseSignature);
  const lines = value.lines === undefined ? [] : listOf(value.lines, DOCUMENT_LIMITS.lines, parseLine);
  if (sign === null || sum === null || !signatures || !lines) return null;

  const image = value.image === undefined ? undefined : parseImage(value.image);
  const veils = value.veils === undefined ? {} : parseVeilHints(value.veils);
  const mark = readAiMark(value.ai);
  if (image === null || !veils || !mark) return null;
  if (hand !== undefined && !isOneOf(DOCUMENT_HANDS, hand)) return null;
  if (ink !== undefined && !isOneOf(DOCUMENT_INKS, ink)) return null;
  if (value.copy !== undefined && value.copy !== true) return null;

  let puzzle: DocumentTextPayload['puzzle'];
  if (value.puzzle !== undefined) {
    if (!isObject(value.puzzle) || !hasOnly(value.puzzle, ['plainFor'])) return null;
    const plainFor = listOf(value.puzzle.plainFor, DOCUMENT_LIMITS.readers, (id) => (isUuid(id) ? id.toLowerCase() : null));
    if (!plainFor) return null;
    puzzle = { plainFor: [...new Set(plainFor)] };
  }

  return {
    v: DOCUMENT_VERSION,
    documentId: documentId.toLowerCase(),
    title,
    pages,
    ...(sign ? { sign } : {}),
    ...(signatures.length > 0 ? { signatures } : {}),
    ...(lines.length > 0 ? { lines } : {}),
    ...(sum ? { sum } : {}),
    ...(image ? { image } : {}),
    ...(hand ? { hand } : {}),
    ...(ink ? { ink } : {}),
    ...(Object.keys(veils).length > 0 ? { veils } : {}),
    ...(puzzle ? { puzzle } : {}),
    ...(value.copy ? { copy: true as const } : {}),
    ...mark,
  };
}

export function parseDocumentSecret(value: unknown): DocumentSecretPayload | null {
  if (!isObject(value) || value.v !== DOCUMENT_VERSION || !hasOnly(value, ['v', 'documentId', 'notes', 'folder', 'template'])) return null;
  const notes = text(value.notes, DOCUMENT_LIMITS.notes);
  const folder = text(value.folder, DOCUMENT_LIMITS.folder);
  if (!isUuid(value.documentId) || notes === null || folder === null) return null;
  if (value.template !== undefined && value.template !== true) return null;
  return { v: DOCUMENT_VERSION, documentId: value.documentId.toLowerCase(), notes, folder, ...(value.template ? { template: true as const } : {}) };
}

/** Whether "Plain text" is offered to a reader with these characters; DM roles always have it */
export const mayReadPlain = (document: Pick<DocumentTextPayload, 'puzzle'>, characterIds: readonly string[], isDm: boolean): boolean =>
  isDm || !document.puzzle || document.puzzle.plainFor.some((id) => characterIds.includes(id));
