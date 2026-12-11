import { describe, expect, it } from 'vitest';
import { docText, parseWikiDoc, type WikiDoc, type WikiNode } from '../doc';
import { fragmentPayload, mergeWikiDoc, parseWikiFragment, splitWikiDoc } from '../secrets';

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
