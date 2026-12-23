import { describe, expect, it } from 'vitest';
import { docText, parseWikiDoc, type WikiDoc, type WikiNode } from '../doc';
import { fragmentPayload, mergeWikiDoc, mergeWikiExtras, parseWikiFragment, splitWikiDoc, splitWikiExtras } from '../secrets';

const P1 = 'p:01a2425b-785b-7f9e-8066-0e75393dc0ea';
const C1 = 'c:01a2425b-785b-7f9e-8066-0e75393dc0eb';
const F1 = '01a24300-0000-7000-8000-000000000001';
const F2 = '01a24300-0000-7000-8000-000000000002';
const F3 = '01a24300-0000-7000-8000-000000000003';

const secret = (fid: string, audience = P1, veil: 'hidden' | 'veiled' = 'hidden') => ({ type: 'secret' as const, attrs: { fid, audience, veil } });
const text = (value: string, marks?: WikiNode['marks']): WikiNode => (marks ? { type: 'text', text: value, marks } : { type: 'text', text: value });
const paragraph = (...content: WikiNode[]): WikiNode => ({ type: 'paragraph', content });
const doc = (...content: WikiNode[]): WikiDoc => ({ type: 'doc', content });

let counter = 0;
const newId = () => `01a24300-0000-7000-8000-${String(900 + ++counter).padStart(12, '0')}`;

describe('splitWikiDoc / mergeWikiDoc', () => {
  it('cuts out a hidden inline passage and puts it back', () => {
    const original = doc(paragraph(text('Born in Greywater '), text('to a family of spies', [secret(F1)]), text(', she says.')));
    const { main, fragments } = splitWikiDoc(original, newId);
    expect(docText(main)).toBe('Born in Greywater , she says.');
    expect(JSON.stringify(main)).not.toContain('spies');
    expect(fragments).toHaveLength(1);
    expect(fragments[0]).toMatchObject({ id: F1, part: 'inline', veil: 'hidden', anchor: { path: [0], offset: 18, before: 'Born in Greywater ', after: ', she says.' } });
    expect(parseWikiDoc(main)).not.toBeNull();
    expect(mergeWikiDoc(main, fragments).doc).toEqual(original);
    // Without the fragment the reader sees nothing of it
    expect(mergeWikiDoc(main, []).doc).toEqual(main);
  });

  it('leaves a veil for veiled passages and replaces it for readers with the key', () => {
    const original = doc(paragraph(text('Public.')), paragraph(text('A secret paragraph about the vault.', [secret(F1, C1, 'veiled')])), paragraph(text('More public.')));
    const { main, fragments } = splitWikiDoc(original, newId);
    expect(main.content[1]).toEqual({ type: 'veilBlock', attrs: { id: F1, size: 2 } });
    expect(fragments[0].part).toBe('block');
    expect(mergeWikiDoc(main, fragments).doc).toEqual(original);
    expect(mergeWikiDoc(main, []).doc.content[1].type).toBe('veilBlock');
  });

  it('shows the veil text to everyone and keeps it for readers with the key', () => {
    const veiled = { type: 'secret' as const, attrs: { fid: F1, audience: C1, veil: 'veiled' as const, hint: 'Ask the ferryman' } };
    const original = doc(paragraph(text('He wants '), text('a black pearl', [veiled]), text('.')));
    const { main, fragments } = splitWikiDoc(original, newId);
    expect(main.content[0].content?.[1]).toEqual({ type: 'veil', attrs: { id: F1, size: 1, hint: 'Ask the ferryman' } });
    expect(parseWikiDoc(main)).toEqual(main);
    const stored = parseWikiFragment(fragmentPayload('01a24300-0000-7000-8000-0000000000ee', fragments[0]));
    expect(stored?.hint).toBe('Ask the ferryman');
    expect(mergeWikiDoc(main, fragments).doc).toEqual(original);
    expect(parseWikiDoc(original, { secrets: true })).toEqual(original);
  });

  it('finds the place again after the text around it changed', () => {
    const original = doc(paragraph(text('The captain '), text('secretly ', [secret(F1)]), text('serves the syndicate.')));
    const { fragments } = splitWikiDoc(original, newId);
    // A player with write access adds a paragraph and words before the passage
    const edited = doc(paragraph(text('New intro.')), paragraph(text('Today the captain serves the syndicate.')));
    const merged = mergeWikiDoc(edited, fragments);
    expect(merged.moved).toEqual([]);
    expect(docText(merged.doc)).toBe('New intro. Today the captain secretly serves the syndicate.');
  });

  it('puts passages whose place is gone at the end', () => {
    const original = doc(paragraph(text('Alpha '), text('hidden', [secret(F1)]), text(' omega')));
    const { fragments } = splitWikiDoc(original, newId);
    const merged = mergeWikiDoc(doc(paragraph(text('Completely different'))), fragments);
    expect(merged.moved).toEqual([F1]);
    expect(docText(merged.doc)).toBe('Completely different hidden');
  });

  it('keeps separate fragments for different audiences and repeated ids', () => {
    const original = doc(paragraph(text('one', [secret(F1)]), text('two', [secret(F2, 'gm')]), text(' gap '), text('three', [secret(F1)])));
    const { main, fragments } = splitWikiDoc(original, newId);
    expect(fragments.map((fragment) => fragment.audience)).toEqual([P1, 'gm', P1]);
    expect(new Set(fragments.map((fragment) => fragment.id)).size).toBe(3);
    expect(docText(main)).toBe('gap');
    const merged = mergeWikiDoc(main, fragments).doc;
    expect(docText(merged)).toBe('onetwo gap three');
    // Only what a reader may open comes back
    expect(docText(mergeWikiDoc(main, fragments.filter((fragment) => fragment.audience === 'gm')).doc)).toBe('two gap');
  });

  it('handles whole list items', () => {
    const item = (value: string, marks?: WikiNode['marks']): WikiNode => ({ type: 'listItem', content: [paragraph(text(value, marks))] });
    const original = doc({ type: 'bulletList', content: [item('open'), item('closed', [secret(F3, C1, 'veiled')]), item('open again')] });
    const { main, fragments } = splitWikiDoc(original, newId);
    expect(main.content[0].content?.[1]).toEqual({ type: 'veilBlock', attrs: { id: F3, size: 1 } });
    expect(parseWikiDoc(main)).not.toBeNull();
    expect(mergeWikiDoc(main, fragments).doc).toEqual(original);
  });

  it('checks stored fragments strictly', () => {
    const original = doc(paragraph(text('a '), text('b', [secret(F1)])));
    const [fragment] = splitWikiDoc(original, newId).fragments;
    const payload = fragmentPayload('01a24300-0000-7000-8000-0000000000aa', fragment);
    expect(parseWikiFragment(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
    expect(parseWikiFragment({ ...payload, content: [text('x', [secret(F2)])] })).toBeNull();
    expect(parseWikiFragment({ ...payload, audience: 'c:x p:y' })).toBeNull();
    expect(parseWikiDoc(original)).toBeNull();
    expect(parseWikiDoc(original, { secrets: true })).toEqual(original);
  });
});

describe('splitWikiExtras / mergeWikiExtras', () => {
  const E1 = '01a24300-0000-7000-8000-0000000000e1';
  const E2 = '01a24300-0000-7000-8000-0000000000e2';
  const image = (n: number) => ({ path: `01a24300-0000-7000-8000-00000000000${n}/01a24300-0000-7000-8000-00000000000${n}.bin`, key: 'A'.repeat(43) + '=', width: 10, height: 10 });

  it('keeps secret relations and images for their audience', () => {
    const payload = {
      links: { relations: [{ id: E1, kind: 'allied' as const }, { id: E2, kind: 'hostile' as const, audience: 'gm' }] },
      gallery: [
        { kind: 'image' as const, image: image(1) },
        { kind: 'image' as const, image: image(2), secret: { fid: F1, audience: C1, veil: 'veiled' as const } },
        { kind: 'image' as const, image: image(3), secret: { fid: F2, audience: 'gm', veil: 'hidden' as const } },
        { kind: 'image' as const, image: image(4) },
      ],
    };
    const split = splitWikiExtras(payload, [], newId);
    expect(split.relations).toEqual([{ id: E1, kind: 'allied' }]);
    expect(split.gallery.map((slot) => slot.kind)).toEqual(['image', 'veil', 'image']);
    expect(split.fragments.map((fragment) => fragment.part)).toEqual(['links', 'image', 'image']);
    for (const fragment of split.fragments) expect(parseWikiFragment(JSON.parse(JSON.stringify(fragmentPayload(E1, fragment))))).not.toBeNull();

    const stored = { links: { relations: split.relations }, gallery: split.gallery };
    expect(mergeWikiExtras(stored, split.fragments)).toEqual(payload);
    // A reader with none of the fragments: the public relation, the veil, the public images
    const reader = mergeWikiExtras(stored, []);
    expect(reader.links.relations).toEqual([{ id: E1, kind: 'allied' }]);
    expect(reader.gallery?.map((slot) => slot.kind)).toEqual(['image', 'veil', 'image']);
  });

  it('reuses the fragment of an audience for its relations', () => {
    const payload = { links: { relations: [{ id: E2, kind: 'hostile' as const, audience: 'gm' }] } };
    const split = splitWikiExtras(payload, [{ id: F3, audience: 'gm', part: 'links' }], newId);
    expect(split.fragments[0].id).toBe(F3);
  });
});

describe('secret passages in tables (FB-22)', () => {
  const cell = (...content: WikiNode[]): WikiNode => ({ type: 'tableCell', content });
  const row = (...content: WikiNode[]): WikiNode => ({ type: 'tableRow', content });
  const table = (...content: WikiNode[]): WikiNode => ({ type: 'table', content });

  it('keeps rows and cells in place when a whole cell or row is secret', () => {
    for (const veil of ['hidden', 'veiled'] as const) {
      const original = doc(
        table(
          row(cell(paragraph(text('Guard'))), cell(paragraph(text('2 cp')))),
          row(cell(paragraph(text('Spymaster', [secret(F1, P1, veil)]))), cell(paragraph(text('100 gp', [secret(F1, P1, veil)])))),
          row(cell(paragraph(text('Cook'))), cell(paragraph(text('owes a '), text('dragon', [secret(F2, P1, veil)])))),
        ),
      );
      const { main, fragments } = splitWikiDoc(original, newId);
      expect(JSON.stringify(main)).not.toMatch(/Spymaster|100 gp|dragon/);
      expect(main.content[0].content!.map((line) => line.content!.map((item) => item.type))).toEqual(Array(3).fill(['tableCell', 'tableCell']));
      expect(parseWikiDoc(main)).toEqual(main);
      expect(fragments).toHaveLength(3);
      const merged = mergeWikiDoc(main, fragments);
      expect(merged.moved).toEqual([]);
      expect(docText(merged.doc)).toBe(docText(original));
      expect(parseWikiDoc(merged.doc, { secrets: true })).not.toBeNull();
    }
  });

  it('cuts a table that is secret as a whole out as one block', () => {
    const original = doc(paragraph(text('Before')), table(row(cell(paragraph(text('Vault', [secret(F1)]))))), paragraph(text('After')));
    const { main, fragments } = splitWikiDoc(original, newId);
    expect(docText(main)).toBe('Before After');
    expect(parseWikiFragment(fragmentPayload('01a24300-0000-7000-8000-0000000000ee', fragments[0]))).not.toBeNull();
    expect(mergeWikiDoc(main, fragments).doc).toEqual(original);
  });
});
