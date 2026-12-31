/** What the wiki shows of an article that has an entry (articles.ts), and what its form leaves in it (EntryPlace.tsx) */
import { describe, expect, it } from 'vitest';

import { linksChanged, linksShown, type PlaceForm } from '../../../components/codex/EntryPlace';
import { emptyWikiDoc } from '../../wiki/doc';
import type { WikiLinks } from '../../wiki/entry';
import { buildWorldGraph, type WorldNode } from '..';
import { withEntries } from '../articles';
import { NO_TIES, type WorldTies } from '../ties';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CITY, GUARD, HOLT, A_CITY, A_GUARD, A_HOLT, A_OTHER] = [1, 2, 3, 11, 12, 13, 14].map(id);

const entry = (nodeId: string, type: string, title: string, wikiId: string | null, more: { ties?: WorldTies; visibility?: string } = {}) =>
  ({ id: nodeId, visibility: more.visibility ?? 'party', payload: { v: 1, title, type, parentId: null, summary: '', wikiId }, ...(more.ties ? { ties: more.ties } : {}) }) as unknown as WorldNode;
const article = (articleId: string, type: string, title: string, links: WikiLinks = {}) => ({ id: articleId, payload: { v: 1 as const, lineageId: articleId, title, type, links, doc: emptyWikiDoc() } }) as unknown as { id: string; payload: import('../hints').WikiArticle['payload'] };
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
  const form = { applies: true, place: { graph: graphOf(city, guard) } } as unknown as PlaceForm;

  it('are only those its entry cannot say', () => {
    expect(linksShown(form, { locatedIn: A_CITY, memberOf: [A_GUARD, A_OTHER] })).toEqual({ memberOf: [A_OTHER] });
    expect(linksShown({ ...form, applies: false }, { locatedIn: A_CITY })).toEqual({ locatedIn: A_CITY });
  });

  it('keep what stands behind them when one changes', () => {
    expect(linksChanged(form, { locatedIn: A_CITY, memberOf: [A_GUARD, A_OTHER] }, {})).toEqual({ locatedIn: A_CITY, memberOf: [A_GUARD] });
  });
});
