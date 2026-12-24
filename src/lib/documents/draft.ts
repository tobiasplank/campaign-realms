/**
 * A document as an editor holds it, its copies and the ready-made templates
 * (plan 20261221_plan_next_stage/07, phase 2). Pure; ids come in as a
 * parameter. The wording of the templates stands in the dictionaries.
 */
import type { FragmentDraft } from '../textFragments';
import { veilToken } from '../textFragments/fragment';
import { DOCUMENT_LIMITS, type DocumentKind, type DocumentPayload, type DocumentSecretPayload, type DocumentTextPayload } from './document';
import type { OpenDocument, SaveDocumentInput } from './index';

export type DocumentDraft = Pick<SaveDocumentInput, 'outside' | 'inside' | 'fragments'> & { secret: NonNullable<SaveDocumentInput['secret']> };

export const emptyDraft = (kind: DocumentKind = 'letter'): DocumentDraft => ({ outside: { kind, cover: '' }, inside: { title: '', pages: [''] }, secret: { notes: '', folder: '' }, fragments: [] });

/** The stored document as a draft; null while its inside can't be read */
export function draftOf(document: OpenDocument): DocumentDraft | null {
  if (document.inside.state !== 'open') return null;
  const { v: _v, textId: _textId, ...outside }: DocumentPayload = document.payload;
  const { v: _w, documentId: _id, ...inside }: DocumentTextPayload = document.inside.row.payload;
  const { notes, folder, template }: Pick<DocumentSecretPayload, 'notes' | 'folder' | 'template'> = document.secret?.payload ?? { notes: '', folder: '' };
  return {
    outside,
    inside,
    secret: { notes, folder, ...(template ? { template } : {}) },
    fragments: document.inside.fragments.map((fragment) => ({ id: fragment.id, audience: fragment.payload.audience, text: fragment.payload.text })),
  };
}

const replaceVeils = (text: string, change: (id: string) => string): string => text.replace(/@\[veil:([0-9a-f-]{36})\]/gi, (_token, id: string) => change(id.toLowerCase()));

/** The same paper again as a document of its own: its hidden passages get new ids, and "Plain text" is allowed for nobody yet */
export function copyDraft(draft: DocumentDraft, newId: () => string): DocumentDraft {
  const ids = new Map(draft.fragments.map((fragment) => [fragment.id, newId()]));
  // Passages the copier can't read are left out, their tokens would stay empty for good
  const page = (text: string) => replaceVeils(text, (id) => (ids.has(id) ? veilToken(ids.get(id) as string) : ''));
  const { veils, puzzle, ...inside } = draft.inside;
  const hints = Object.fromEntries(Object.entries(veils ?? {}).flatMap(([id, hint]) => (ids.has(id) ? [[ids.get(id) as string, hint]] : [])));
  const { template: _template, ...secret } = draft.secret;
  return {
    outside: { ...draft.outside },
    inside: { ...inside, pages: inside.pages.map(page), ...(Object.keys(hints).length > 0 ? { veils: hints } : {}), ...(puzzle ? { puzzle: { plainFor: [] } } : {}) },
    secret,
    fragments: draft.fragments.map((fragment): FragmentDraft => ({ ...fragment, id: ids.get(fragment.id) as string })),
  };
}

/** Kind and look of the ready-made templates; the texts are `documents.builtIn.<id>` */
export const BUILT_IN_TEMPLATES = {
  nobility: { kind: 'deed', seal: 'red' },
  sale: { kind: 'deed' },
  warrant: { kind: 'wanted' },
  invitation: { kind: 'letter', seal: 'red' },
  farewell: { kind: 'letter', wear: 'wet' },
  ransom: { kind: 'note', wear: 'torn' },
  tavern: { kind: 'receipt' },
  ship: { kind: 'charter', wear: 'worn' },
} as const satisfies Record<string, Pick<DocumentPayload, 'kind' | 'seal' | 'wear'>>;
export type BuiltInTemplate = keyof typeof BUILT_IN_TEMPLATES;
export const BUILT_IN_IDS = Object.keys(BUILT_IN_TEMPLATES) as BuiltInTemplate[];

export interface TemplateText {
  title: string;
  text?: string;
  sign?: string;
  /** Who signs, divided by `|` */
  roles?: string;
  /** Items of a receipt, `text=amount`, divided by `|` */
  lines?: string;
  sum?: string;
}

export function builtInDraft(id: BuiltInTemplate, words: TemplateText): DocumentDraft {
  const { kind, ...look }: Pick<DocumentPayload, 'kind' | 'seal' | 'wear'> = BUILT_IN_TEMPLATES[id];
  const list = (value: string | undefined) => value?.split('|') ?? [];
  const signatures = list(words.roles).map((role) => ({ name: '', role }));
  const lines = list(words.lines).map((line) => {
    const [text, amount = ''] = line.split('=');
    return { text, amount };
  });
  return {
    outside: { kind, cover: '', ...look },
    inside: {
      title: words.title,
      pages: [words.text ?? ''],
      ...(words.sign ? { sign: words.sign } : {}),
      ...(signatures.length > 0 ? { signatures } : {}),
      ...(lines.length > 0 ? { lines } : {}),
      ...(words.sum ? { sum: words.sum } : {}),
    },
    secret: { notes: '', folder: '' },
    fragments: [],
  };
}

/** Papers with lines for signatures; the others end with a single name */
export const signedByMany = (kind: DocumentKind): boolean => kind === 'deed' || kind === 'charter';

/**
 * What a paper of its kind can show, without the rest: the editor keeps lines
 * and signatures while the kind changes, so changing it back loses nothing,
 * but only what stands on the paper is stored.
 */
export function fitDraft(draft: DocumentDraft): DocumentDraft {
  const { kind } = draft.outside;
  const { sign, signatures, lines, sum, image, veils, ...inside } = draft.inside;
  const pages = inside.pages.map((page) => page.trim());
  while (pages.length > 1 && !pages.at(-1)) pages.pop();
  if (kind === 'picture') pages.splice(1);
  const names = signedByMany(kind) ? (signatures ?? []).map((entry) => ({ name: entry.name.trim(), role: entry.role.trim() })).filter((entry) => entry.name || entry.role) : [];
  const items = kind === 'receipt' ? (lines ?? []).map((line) => ({ text: line.text.trim(), amount: line.amount.trim() })).filter((line) => line.text) : [];
  const name = signedByMany(kind) || kind === 'picture' ? '' : (sign?.trim() ?? '');
  const total = kind === 'receipt' ? (sum?.trim() ?? '') : '';
  const text = pages.join('\n');
  const hints = Object.fromEntries(Object.entries(veils ?? {}).filter(([id]) => text.includes(veilToken(id))));
  return {
    outside: { ...draft.outside, cover: draft.outside.cover.trim() },
    inside: {
      ...inside,
      title: inside.title.trim(),
      pages,
      ...(name ? { sign: name } : {}),
      ...(names.length > 0 ? { signatures: names } : {}),
      ...(items.length > 0 ? { lines: items } : {}),
      ...(total ? { sum: total } : {}),
      ...(image && kind !== 'receipt' ? { image } : {}),
      ...(Object.keys(hints).length > 0 ? { veils: hints } : {}),
    },
    secret: { ...draft.secret, folder: draft.secret.folder.trim() },
    fragments: draft.fragments.filter((fragment) => text.includes(veilToken(fragment.id))),
  };
}

/** All pages together, against the limit of a row */
export const textTooLong = (draft: DocumentDraft): boolean => draft.inside.pages.reduce((sum, page) => sum + page.length, 0) > DOCUMENT_LIMITS.text;
