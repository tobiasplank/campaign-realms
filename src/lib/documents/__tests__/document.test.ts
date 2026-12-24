/** Documents: strict parsers of the outside, the inside and the DM notes (plan 07, phase 2) */
import { describe, expect, it } from 'vitest';
import { DOCUMENT_LIMITS, mayReadPlain, parseDocument, parseDocumentSecret, parseDocumentText } from '../document';

const ID = '00000000-0000-7000-8000-0000000000d1';
const TEXT_ID = '00000000-0000-7000-8000-0000000000d2';
const HERO = '00000000-0000-7000-8000-0000000000c1';
const KEY = `${'A'.repeat(43)}=`;

const outside = { v: 1, kind: 'letter', cover: 'For Mira', textId: TEXT_ID };
const inside = { v: 1, documentId: ID, title: 'Dearest Mira', pages: ['Stay away from the harbour.'] };
const secret = { v: 1, documentId: ID, notes: 'Written under duress', folder: 'Harbour' };

describe('parseDocument', () => {
  it('reads the outside', () => {
    expect(parseDocument(outside)).toEqual(outside);
    expect(parseDocument({ ...outside, wear: 'burnt', seal: 'blue' })).toEqual({ ...outside, wear: 'burnt', seal: 'blue' });
  });

  it('refuses anything of the inside, so a sealed text never travels on the envelope', () => {
    for (const extra of [{ title: 'Dearest Mira' }, { pages: ['Text'] }, { sign: 'Tolin' }, { image: {} }]) expect(parseDocument({ ...outside, ...extra })).toBeNull();
  });

  it('refuses unknown kinds, wear, seals and versions', () => {
    for (const change of [{ kind: 'scroll' }, { wear: 'fresh' }, { seal: 'gold' }, { textId: 'x' }, { cover: 'x'.repeat(DOCUMENT_LIMITS.cover + 1) }, { v: 2 }]) expect(parseDocument({ ...outside, ...change })).toBeNull();
  });
});

describe('parseDocumentText', () => {
  it('reads every field and drops empty ones', () => {
    const full = {
      ...inside,
      sign: 'Tolin',
      signatures: [{ name: '', role: 'Reeve' }],
      lines: [{ text: 'Two beds', amount: '1 GP' }],
      sum: '1 GP',
      image: { path: 'campaign/file.enc', key: KEY, ink: true },
      hand: 'fine',
      ink: 'blue',
      veils: { [ID]: 'A stain' },
      puzzle: { plainFor: [HERO] },
      copy: true,
    };
    expect(parseDocumentText(full)).toEqual(full);
    expect(parseDocumentText({ ...inside, sign: ' ', sum: '', lines: [], signatures: [], veils: {} })).toEqual(inside);
  });

  it('needs a title and one to twenty pages', () => {
    const pages = (count: number) => Array.from({ length: count }, () => 'x');
    expect(parseDocumentText({ ...inside, title: ' ' })).toBeNull();
    expect(parseDocumentText({ ...inside, pages: [] })).toBeNull();
    expect(parseDocumentText({ ...inside, pages: pages(DOCUMENT_LIMITS.pages) })).not.toBeNull();
    expect(parseDocumentText({ ...inside, pages: pages(DOCUMENT_LIMITS.pages + 1) })).toBeNull();
  });

  it('limits one page and all pages together', () => {
    const page = 'x'.repeat(DOCUMENT_LIMITS.page);
    expect(parseDocumentText({ ...inside, pages: [`${page}x`] })).toBeNull();
    expect(parseDocumentText({ ...inside, pages: Array.from({ length: 5 }, () => page) })).not.toBeNull();
    expect(parseDocumentText({ ...inside, pages: [...Array.from({ length: 5 }, () => page), 'x'] })).toBeNull();
  });

  it('refuses unknown keys, also in nested entries', () => {
    const image = { path: 'campaign/file.enc', key: KEY, ink: false };
    for (const extra of [{ notes: '' }, { lines: [{ text: 'a', amount: '', note: '' }] }, { signatures: [{ name: '', role: '' }] }, { image: { ...image, source: 'npc' } }, { image: { ...image, path: '../x' } }, { puzzle: { plainFor: ['x'] } }, { puzzle: {} }, { copy: false }, { hand: 'neon' }, { ink: 'gold' }]) expect(parseDocumentText({ ...inside, ...extra })).toBeNull();
  });
});

describe('parseDocumentSecret', () => {
  it('reads notes, folder and template mark', () => {
    expect(parseDocumentSecret(secret)).toEqual(secret);
    expect(parseDocumentSecret({ ...secret, template: true })).toEqual({ ...secret, template: true });
  });

  it('refuses other values', () => {
    for (const change of [{ template: false }, { folder: 'x'.repeat(DOCUMENT_LIMITS.folder + 1) }, { documentId: null }, { extra: 1 }]) expect(parseDocumentSecret({ ...secret, ...change })).toBeNull();
  });
});

describe('mayReadPlain', () => {
  it('is locked only for a puzzle, and not for the characters it names or DM roles', () => {
    const puzzle = { puzzle: { plainFor: [HERO] } };
    expect(mayReadPlain({}, [], false)).toBe(true);
    expect(mayReadPlain(puzzle, [], false)).toBe(false);
    expect(mayReadPlain(puzzle, [HERO], false)).toBe(true);
    expect(mayReadPlain(puzzle, [], true)).toBe(true);
  });
});
