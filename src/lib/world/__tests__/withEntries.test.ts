/** What the wiki shows of an article that has an entry (articles.ts), and what its form leaves in it (EntryPlace.tsx) */
import { describe, expect, it } from 'vitest';

import { linksChanged, linksShown, type PlaceForm } from '../../../components/codex/EntryPlace';
import { emptyWikiDoc } from '../../wiki/doc';
import type { WikiLinks } from '../../wiki/entry';
import { buildWorldGraph, type WorldNode } from '..';
import { linksBeside, withEntries, type Stand } from '../articles';
import { NO_TIES, type WorldTies } from '../ties';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CITY, GUARD, HOLT, A_CITY, A_GUARD, A_HOLT, A_OTHER] = [1, 2, 3, 11, 12, 13, 14].map(id);

const entry = (nodeId: string, type: string, title: string, wikiId: string | null, more: { ties?: WorldTies; visibility?: string } = {}) =>
  ({ id: nodeId, visibility: more.visibility ?? 'party', payload: { v: 1, title, type, parentId: null, summary: '', wikiId }, ...(more.ties ? { ties: more.ties } : {}) }) as unknown as WorldNode;
const article = (articleId: string, type: string, title: string, links: WikiLinks = {}) => ({ id: articleId, visibility: 'party', payload: { v: 1 as const, lineageId: articleId, title, type, links, doc: emptyWikiDoc() } }) as unknown as { id: string; visibility: string; payload: import('../hints').WikiArticle['payload'] };
const graphOf = (...nodes: WorldNode[]) => buildWorldGraph(nodes, 'en');

const city = entry(CITY, 'city', 'Greyport', A_CITY);
const guard = entry(GUARD, 'military', 'Harbour guard', A_GUARD);

describe('articles beside their entries', () => {
  it('say what the entry says, and keep relations and what has no entry', () => {
    const holt = entry(HOLT, 'person', 'Marek Holt', A_HOLT, { ties: { ...NO_TIES, places: [CITY], member: [{ id: GUARD, rank: 'Captain' }] } });
    const items = [article(A_CITY, 'city', 'Greyport'), article(A_GUARD, 'military', 'Harbour guard'), article(A_HOLT, 'person', 'Marek Holt', { memberOf: [A_OTHER], relations: [{ id: A_CITY, label: 'born in' }] as WikiLinks['relations'] })];
    const { items: shown, entries } = withEntries(items, graphOf(city, guard, holt));
    expect(shown[2].payload.links).toEqual({ locatedIn: A_CITY, memberOf: [A_GUARD, A_OTHER], relations: [{ id: A_CITY, label: 'born in' }] });
    expect(entries.get(A_HOLT)).toMatchObject({ places: [{ id: CITY, articleId: A_CITY }], member: [{ id: GUARD, rank: 'Captain' }] });
  });

  it('stay as they are where the reader has no entry', () => {
    const items = [article(A_HOLT, 'person', 'Marek Holt', { locatedIn: A_CITY })];
    const { items: shown, entries } = withEntries(items, graphOf(city));
    expect(shown[0]).toBe(items[0]);
    expect(entries.size).toBe(0);
  });

  it('name an entry whose article the reader lacks by its title, without an article to open', () => {
    const holt = entry(HOLT, 'person', 'Marek Holt', A_HOLT, { ties: { ...NO_TIES, places: [CITY] } });
    const { items: shown, entries } = withEntries([article(A_HOLT, 'person', 'Marek Holt')], graphOf(city, holt));
    expect(entries.get(A_HOLT)?.places).toEqual([{ id: CITY, title: 'Greyport', articleId: null }]);
    expect(shown[0].payload.links).toEqual({});
  });
});

describe('links in the form of an article', () => {
  const form = { applies: true, place: { graph: graphOf(city, guard), node: null, parentId: null, ties: NO_TIES }, change: () => undefined } as unknown as PlaceForm;

  it('are only those its entry cannot say', () => {
    expect(linksShown(form, 'person', { locatedIn: A_CITY, memberOf: [A_GUARD, A_OTHER] })).toEqual({ memberOf: [A_OTHER] });
    expect(linksShown({ ...form, applies: false }, 'person', { locatedIn: A_CITY })).toEqual({ locatedIn: A_CITY });
  });

  it('hold on to where it belongs when one of them changes, and leave everything as it is when only a relation does', () => {
    const before = { locatedIn: A_CITY, memberOf: [A_GUARD, A_OTHER] };
    let held = 0;
    const counting = { ...form, change: () => void held++ } as unknown as PlaceForm;
    expect(linksChanged(counting, 'person', before, { memberOf: [A_OTHER], relations: [{ id: A_CITY, kind: 'hostile' }] })).toEqual({ ...before, relations: [{ id: A_CITY, kind: 'hostile' }] });
    expect(held).toBe(0);
    expect(linksChanged(counting, 'person', before, {})).toEqual({});
    expect(held).toBe(1);
  });
});

describe('what an entry has no room for', () => {
  const stand = (type: string, more: Partial<Stand> = {}): Stand => ({ type, parentId: null, ties: NO_TIES, ...more });
  const beside = (type: string, links: WikiLinks, at: Stand, ...nodes: WorldNode[]) => linksBeside({ payload: { type, links } }, at, graphOf(city, guard, holt, ...nodes));
  const holt = entry(HOLT, 'person', 'Marek Holt', A_HOLT);
  const [LAND, A_LAND, ORDER, A_ORDER] = [4, 15, 5, 16].map(id);
  const land = entry(LAND, 'region', 'The coast', A_LAND);
  const order = entry(ORDER, 'authority', 'Harbour council', A_ORDER);

  it('is an organization a place belongs to, with the rank there', () => {
    const links = { locatedIn: A_CITY, partOf: { id: A_GUARD, rank: 'Outpost' }, memberOf: [A_ORDER] };
    expect(beside('building', links, stand('building', { parentId: CITY }), order)).toEqual({ partOf: links.partOf, memberOf: [A_ORDER] });
  });

  it('is the second of two places, whichever the entry took', () => {
    const links = { locatedIn: A_CITY, partOf: { id: A_LAND } };
    expect(beside('building', links, stand('building', { parentId: CITY }), land)).toEqual({ partOf: { id: A_LAND } });
    expect(beside('building', links, stand('building', { parentId: LAND }), land)).toEqual({ partOf: { id: A_CITY } });
    // Stored like that it still stands there the next time
    expect(beside('building', { partOf: { id: A_CITY } }, stand('building', { parentId: LAND }), land)).toEqual({ partOf: { id: A_CITY } });
    // One in the other: said already
    const within = { ...city, payload: { ...city.payload, parentId: LAND } } as WorldNode;
    expect(linksBeside({ payload: { type: 'building', links } }, stand('building', { parentId: CITY }), graphOf(within, land))).toEqual({});
  });

  it('is every organization above but one, and a rank in it', () => {
    const at = (partOf: string | null) => stand('military', { ties: { ...NO_TIES, partOf } });
    expect(beside('military', { memberOf: [A_GUARD, A_ORDER] }, at(null), order)).toEqual({ memberOf: [A_GUARD, A_ORDER] });
    expect(beside('military', { memberOf: [A_GUARD, A_ORDER] }, at(ORDER), order)).toEqual({ memberOf: [A_GUARD] });
    expect(beside('military', { partOf: { id: A_GUARD }, memberOf: [A_ORDER] }, at(GUARD), order)).toEqual({ memberOf: [A_ORDER] });
    expect(beside('military', { partOf: { id: A_GUARD }, memberOf: [A_ORDER] }, at(ORDER), order)).toEqual({ memberOf: [A_GUARD] });
    expect(beside('military', { partOf: { id: A_GUARD, rank: 'Vanguard' } }, at(GUARD))).toEqual({ partOf: { id: A_GUARD, rank: 'Vanguard' } });
  });

  it('is a place a person belongs to, and a person they are with', () => {
    expect(beside('person', { locatedIn: A_HOLT, partOf: { id: A_CITY }, memberOf: [A_GUARD] }, stand('person'))).toEqual({ locatedIn: A_HOLT, partOf: { id: A_CITY } });
  });

  it('stands at the article next to what the entry says', () => {
    const inn = entry(ORDER, 'building', 'Salt store', A_ORDER, {});
    inn.payload.parentId = CITY;
    const { entries } = withEntries([article(A_CITY, 'city', 'Greyport'), article(A_GUARD, 'military', 'Harbour guard'), article(A_ORDER, 'building', 'Salt store', { locatedIn: A_CITY, memberOf: [A_GUARD] })], graphOf(city, guard, inn));
    expect(entries.get(A_ORDER)).toMatchObject({ places: [{ id: CITY }], beside: { memberOf: [A_GUARD] } });
  });
});

describe('what only Dungeon Masters know', () => {
  it('is marked in every line, also for an article some players read', () => {
    const secret = entry(CITY, 'city', 'Greyport', A_CITY, { visibility: 'gm' });
    const holt = entry(HOLT, 'person', 'Marek Holt', A_HOLT, { ties: { ...NO_TIES, places: [CITY], member: [{ id: GUARD }] } });
    const at = (visibility: string, links: WikiLinks, ...nodes: WorldNode[]) => withEntries([{ ...article(A_HOLT, 'person', 'Marek Holt', links), visibility }], graphOf(...nodes)).entries.get(A_HOLT);
    expect(at('party', {}, secret, guard, holt)).toMatchObject({ places: [{ id: CITY, gmOnly: true }], member: [{ id: GUARD }] });
    expect(at('party', {}, city, guard, holt)?.places[0].gmOnly).toBeUndefined();
    const own = { ...holt, visibility: 'gm' } as WorldNode;
    const some = at('selected', { locatedIn: A_CITY }, city, guard, own);
    expect([some?.places[0].gmOnly, some?.member[0].gmOnly]).toEqual([undefined, true]);
    expect(at('gm', {}, city, guard, own)?.places[0].gmOnly).toBeUndefined();
  });
});
