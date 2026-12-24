import { describe, expect, it } from 'vitest';
import { docHeadings, docText, docWikiLinks, parseWikiDoc, safeHref } from '../doc';
import { cleanWikiPayload, newWikiPayload, parseWikiPayload, type WikiPayload } from '../entry';
import { ancestors, buildWikiGraph, searchWiki, wikiCode, wikiTree, type WikiItem } from '../graph';
import { parseContentPayload } from '../../campaignContent/registry';
import { WIKI_CONTENT } from '../kinds';

const ID = (n: number) => `01a26${String(n).padStart(3, '0')}-0000-7000-8000-${String(n).padStart(12, '0')}`;

const doc = {
  type: 'doc',
  content: [
    { type: 'heading', attrs: { level: 2, textAlign: null }, content: [{ type: 'text', text: 'History' }] },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Founded by ' },
        { type: 'text', text: 'Duke Aldric', marks: [{ type: 'wikiLink', attrs: { id: ID(2) } }, { type: 'bold' }] },
        { type: 'text', text: ', see ', marks: [] },
        { type: 'text', text: 'the map', marks: [{ type: 'link', attrs: { href: 'https://example.com/map', target: '_blank', rel: 'noopener' } }] },
      ],
    },
    { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Walls' }] }] }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'History' }] },
    { type: 'paragraph' },
  ],
};

describe('wiki documents', () => {
  it('keeps known nodes and marks and drops extra attributes', () => {
    const parsed = parseWikiDoc(doc);
    expect(parsed).not.toBeNull();
    expect(parsed!.content[0]).toEqual({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'History' }] });
    expect(parsed!.content[1].content![3].marks).toEqual([{ type: 'link', attrs: { href: 'https://example.com/map' } }]);
    expect(docText(parsed!)).toBe('History Founded by Duke Aldric, see the map Walls History');
    expect(docHeadings(parsed!).map((heading) => heading.anchor)).toEqual(['history', 'history-2']);
    expect(docWikiLinks(parsed!)).toEqual([ID(2)]);
  });

  it('rejects unknown content, scripts and oversized documents', () => {
    expect(parseWikiDoc({ type: 'doc', content: [{ type: 'image', attrs: { src: 'x' } }] })).toBeNull();
    expect(parseWikiDoc({ type: 'doc', content: [{ type: 'text', text: 'loose' }] })).toBeNull();
    expect(parseWikiDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] })).toBeNull();
    expect(parseWikiDoc({ type: 'doc', content: [{ type: 'heading', attrs: { level: 9 }, content: [] }] })).toBeNull();
    expect(parseWikiDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(200_001) }] }] })).toBeNull();
    expect(safeHref('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(safeHref('data:text/html,x')).toBeNull();
  });
});

const payload = (title: string, links: WikiPayload['links'] = {}, extra: Partial<WikiPayload> = {}): WikiPayload => ({
  ...newWikiPayload(ID(900), title),
  links,
  ...extra,
});

describe('wiki payloads', () => {
  it('round-trips and is accepted as campaign content', () => {
    const value = payload('Eastbrook', { locatedIn: ID(1), relations: [{ id: ID(3), kind: 'hostile' }] }, { type: 'city', status: 'custom', statusLabel: 'Besieged', aliases: ['The Brook'] });
    expect(parseWikiPayload(JSON.parse(JSON.stringify(value)))).toEqual(value);
    expect(parseContentPayload(WIKI_CONTENT, 'wiki', value).ok).toBe(true);
    expect(parseWikiPayload({ ...value, ai: true })?.ai).toBe('generated');
    expect(parseWikiPayload({ ...value, ai: 'true' })).toBeNull();
  });

  it('rejects missing labels and unknown fields', () => {
    expect(parseWikiPayload({ ...payload('A'), type: 'custom' })).toBeNull();
    expect(parseWikiPayload({ ...payload('A'), status: 'custom' })).toBeNull();
    expect(parseWikiPayload({ ...payload(' ') })).toBeNull();
    expect(parseWikiPayload({ ...payload('A'), extra: 1 })).toBeNull();
    expect(parseWikiPayload(payload('A', { relations: [{ id: ID(2), kind: 'custom' }] }))).toBeNull();
  });

  it('cleans an edited payload', () => {
    const self = ID(5);
    const cleaned = cleanWikiPayload(
      { ...payload('  Keep  ', { locatedIn: self, memberOf: [ID(1), ID(1), self], relations: [{ id: ID(2), kind: 'custom', label: ' ' }, { id: ID(3), kind: 'allied' }, { id: ID(3), kind: 'allied' }] }), type: 'custom', typeLabel: ' ', summary: '  ', rank: ' Captain ' },
      self,
    );
    expect(cleaned).toEqual({ ...payload('Keep'), type: 'lore', rank: 'Captain', links: { memberOf: [ID(1)], relations: [{ id: ID(3), kind: 'allied' }] } });
    expect(parseWikiPayload(cleaned)).toEqual(cleaned);
  });
});

const item = (n: number, title: string, links: WikiPayload['links'] = {}, extra: Partial<WikiPayload> = {}): WikiItem => ({
  id: ID(n),
  code: wikiCode(ID(n)),
  visibility: 'party',
  updatedAt: '2026-12-11T00:00:00Z',
  payload: payload(title, links, extra),
});

describe('wiki graph', () => {
  const vale = item(1, 'Vale', {}, { type: 'duchy' });
  const brook = item(2, 'Eastbrook', { locatedIn: ID(1) }, { type: 'city' });
  const mill = item(3, 'Old Mill', { locatedIn: ID(2) }, { type: 'building' });
  const watch = item(4, 'City Watch', { locatedIn: ID(2) }, { type: 'military' });
  const hale = item(5, 'Sergeant Hale', { partOf: { id: ID(4), rank: 'Sergeant' }, memberOf: [ID(4)], relations: [{ id: ID(6), kind: 'hostile' }] }, { type: 'person', summary: 'Grumpy veteran' });
  const loopA = item(7, 'Loop A', { locatedIn: ID(8) });
  const loopB = item(8, 'Loop B', { locatedIn: ID(7) });
  const graph = buildWikiGraph([hale, mill, brook, vale, watch, loopA, loopB], 'en');

  it('codes are short, stable and resolvable', () => {
    expect(wikiCode(ID(2))).toBe(brook.code);
    expect(graph.byCode.get(brook.code)).toBe(brook);
  });

  it('builds trees and chains without loops or unknown entries', () => {
    expect(ancestors(graph, mill, 'locatedIn').map((entry) => entry.payload.title)).toEqual(['Eastbrook', 'Vale']);
    expect(ancestors(graph, loopA, 'locatedIn').map((entry) => entry.payload.title)).toEqual(['Loop B']);
    const tree = wikiTree(graph, 'locatedIn', () => true);
    const titles = (nodes: typeof tree): unknown[] => nodes.map((node) => [node.item.payload.title, titles(node.children)]);
    expect(titles(tree.filter((node) => node.item.payload.title === 'Vale'))).toEqual([['Vale', [['Eastbrook', [['City Watch', []], ['Old Mill', []]]]]]]);
    const all = new Set<string>();
    const collect = (nodes: typeof tree) => nodes.forEach((node) => { expect(all.has(node.item.id)).toBe(false); all.add(node.item.id); collect(node.children); });
    collect(tree);
    expect(all.has(loopA.id) && all.has(loopB.id)).toBe(true);
  });

  it('indexes memberships, relations to visible entries and search', () => {
    expect(graph.members.get(ID(4))?.map((entry) => entry.payload.title)).toEqual(['Sergeant Hale']);
    expect(graph.parts.get(ID(4))?.map((entry) => entry.payload.title)).toEqual(['Sergeant Hale']);
    expect(graph.incoming.has(ID(6))).toBe(false);
    expect(searchWiki(graph, 'grumpy sergeant').map((entry) => entry.payload.title)).toEqual(['Sergeant Hale']);
  });
});
