import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestError, server, type Row } from './contentServer';

vi.mock('../../campaignContent/client', async () => (await import('./contentServer')).contentClient);
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { emptyWikiDoc } from '../../wiki/doc';
import type { WikiLinks } from '../../wiki/entry';
import type { WikiArticle, WorldHint } from '../hints';
import { buildWorldGraph, loadWorldNodes, saveWorldNode, type WorldNode } from '..';
import { connect, deleteEntryAlone, enterAgain, letGo, keepApart, keepsWords, linkBoth, putAway, saveArticleEntry, settleChoice, settleClash, takenOver, wordsAfter, wordsOfArticle } from '../pairs';
import { ChangedMeanwhileError } from '../formBase';
import { linksToStore } from '../stored';
import { bringTogether, entryIdOf } from '../together';
import { NO_TIES, type WorldTies } from '../ties';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CITY, GUARD, HOLT, TALE] = [1, 2, 3, 4].map(id);
const DM_KEY = new Uint8Array(32).fill(7);
const keys = { keys: { dm: { key: DM_KEY, version: 1 }, campaign: { key: DM_KEY, version: 1 } } } as unknown as CampaignKeys;
const me = {} as Identity;
const rows = () => server.rows as Row[];
const ofKind = (kind: string) => rows().filter((row) => row.kind === kind);

const article = (articleId: string, type: string, title: string, links: WikiLinks = {}, visibility: WikiArticle['visibility'] = 'party', more: object = {}): WikiArticle => {
  const payload = { v: 1, lineageId: articleId, title, type, links, doc: emptyWikiDoc(), ...more };
  server.rows = server.rows.filter((row) => (row as Row).id !== articleId);
  server.rows.push({ id: articleId, kind: 'wiki', visibility, revision: 1, updatedAt: String(++server.clock).padStart(6, '0'), payload, grants: [], rekeyRequired: false } as unknown as Row);
  return { id: articleId, visibility, payload };
};
const entry = (title: string, type: 'city' | 'military' | 'person', more: { ties?: WorldTies; wikiId?: string; visibility?: 'party' | 'gm'; summary?: string } = {}) =>
  saveWorldNode({ campaignId: 'c', title, type, parentId: null, summary: '', visibility: 'party', wikiId: null, ...more }, null, keys, me);
const WORDS = { locatedIn: 'Located in', partOf: 'Part of', memberOf: 'Member of' };
const run = async () => (await bringTogether('c', keys, me, 'en', WORDS))!;
const nodes = async () => new Map((await loadWorldNodes('c', keys, me)).map((node) => [node.payload.title as string, node]));
const nodeOf = async (title: string): Promise<WorldNode> => (await nodes()).get(title)!;
const hint = async <K extends WorldHint['kind']>(kind: K) => (await run()).hints.find((known) => known.kind === kind) as Extract<WorldHint, { kind: K }>;

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], clock: 0, dm: true, fail: null });
});

describe('an article saved with its entry', () => {
  const save = (known: WikiArticle, before: WikiArticle | null, node: WorldNode | null, ties = NO_TIES, opened = node) => saveArticleEntry({ campaignId: 'c', article: known, before, node, opened, graph: { byId: new Map() }, parentId: null, ties }, keys, me);

  it('makes the entry under the id every page would give it', async () => {
    const guard = article(GUARD, 'military', 'Harbour guard', {}, 'party', { summary: 'Keeps the quay.' });
    const city = await entry('Greyport', 'city');
    await save(guard, null, null, { ...NO_TIES, places: [city], seat: city });
    const made = await nodeOf('Harbour guard');
    expect(made).toMatchObject({ id: await entryIdOf('c', GUARD, DM_KEY), visibility: 'party', payload: { wikiId: GUARD, summary: 'Keeps the quay.' }, ties: { places: [city], seat: city } });
    expect((await run()).changed).toBe(false);
  });

  it('writes over the entry another page made at the same moment', async () => {
    const guard = article(GUARD, 'military', 'Harbour guard');
    const city = await entry('Greyport', 'city');
    await run();
    await save(guard, null, null, { ...NO_TIES, places: [city], seat: city });
    expect(ofKind('world')).toHaveLength(2);
    expect((await nodeOf('Harbour guard')).ties?.places).toEqual([city]);
  });

  it('never writes over where another DM put the entry since the form was filled in', async () => {
    const guard = article(GUARD, 'military', 'Harbour guard');
    const [port, fort] = [await entry('Greyport', 'city'), await entry('Old fort', 'city')];
    await run();
    const opened = await nodeOf('Harbour guard');
    const at = (city: string): WorldTies => ({ ...NO_TIES, places: [city], seat: city });
    await save(guard, guard, opened, at(port));
    // Known by now, and not known yet
    await expect(save(guard, guard, await nodeOf('Harbour guard'), at(fort), opened)).rejects.toBeInstanceOf(ChangedMeanwhileError);
    await expect(save(guard, guard, opened, at(fort))).rejects.toBeInstanceOf(ChangedMeanwhileError);
    expect((await nodeOf('Harbour guard')).ties).toMatchObject({ places: [port], seat: port });
  });

  it('makes none for a story, and hides that of an article for some players', async () => {
    expect(await save(article(TALE, 'lore', 'The dark lighthouse'), null, null)).toBeNull();
    await save(article(HOLT, 'person', 'Marek Holt', {}, 'selected'), null, null);
    expect(ofKind('world').map(({ visibility }) => visibility)).toEqual(['gm']);
  });

  it('changes only the words both had alike', async () => {
    const before = article(GUARD, 'military', 'Harbour guard', {}, 'party', { summary: 'Keeps the quay.' });
    const known = await entry('Harbour guard', 'military', { wikiId: GUARD, summary: 'Twelve of them.', visibility: 'gm' });
    const now = article(GUARD, 'military', 'Harbour watch', {}, 'party', { summary: 'Keeps the piers.' });
    await save(now, before, await nodeOf('Harbour guard'));
    expect(await nodeOf('Harbour watch')).toMatchObject({ id: known, visibility: 'gm', payload: { summary: 'Twelve of them.' } });
  });

  it('opens and closes the entry with it when both were read by the same members', () => {
    const node = { visibility: 'party', payload: { title: 'A', type: 'city', summary: '' } } as unknown as WorldNode;
    const words = wordsOfArticle({ id: CITY, visibility: 'party', payload: { title: 'A', type: 'city', links: {} } });
    expect(wordsAfter(node, words, { ...words, readers: 'gm' }).visibility).toBe('gm');
    expect(wordsAfter({ ...node, visibility: 'gm' }, words, { ...words, title: 'B' })).toMatchObject({ title: 'B', visibility: 'gm' });
    expect(wordsAfter(node, null, { ...words, title: 'B', readers: 'gm' })).toMatchObject({ title: 'A', visibility: 'party' });
  });

  it('leaves the words of an entry that more members read than the article', () => {
    const node = { visibility: 'party', payload: { title: 'A', type: 'city', summary: 'Old.' } } as unknown as WorldNode;
    const words = { title: 'A', type: 'city', summary: 'Old.', readers: 'gm' as const };
    const now = { ...words, title: 'B', summary: 'New.' };
    expect(wordsAfter(node, words, now)).toEqual({ title: 'A', type: 'city', summary: 'Old.', visibility: 'party' });
    expect(keepsWords(node, words, now)).toBe(true);
    expect(keepsWords(node, words, words)).toBe(false);
    expect(keepsWords({ ...node, visibility: 'gm' }, words, now)).toBe(false);
    // Opened or closed together with the article it follows
    expect(wordsAfter(node, { ...words, readers: 'party' }, now)).toMatchObject({ title: 'B', visibility: 'gm' });
    expect(wordsAfter(node, words, { ...now, readers: 'party' })).toMatchObject({ title: 'B', visibility: 'party' });
  });
});

describe('links that stay in an article', () => {
  it('are those without an entry, and for some players those every member knows', async () => {
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'military', 'Harbour guard', {}, 'gm');
    await run();
    const graph = buildWorldGraph(await loadWorldNodes('c', keys, me), 'en');
    const [city, guard] = [graph.byWikiId.get(CITY)!.id, graph.byWikiId.get(GUARD)!.id];
    const seen = (articleId: string) => rows().find((row) => row.id === articleId)?.visibility;
    const links = { type: 'person', parentId: null, ties: { ...NO_TIES, places: [city], member: [{ id: guard }] } };
    const holt = article(HOLT, 'person', 'Marek Holt', { locatedIn: CITY, memberOf: [TALE] });
    expect(linksToStore(holt, links, graph, seen, WORDS)).toEqual({ memberOf: [TALE] });
    expect(linksToStore({ ...holt, visibility: 'selected' }, links, graph, seen, WORDS)).toEqual({ locatedIn: CITY, memberOf: [TALE] });
  });
});

describe('answers to hints', () => {
  it('link an entry with the article of the same name', async () => {
    const known = await entry('Greyport', 'city');
    article(CITY, 'city', 'Greyport');
    await linkBoth('c', await hint('name'), keys, me);
    expect(await nodeOf('Greyport')).toMatchObject({ id: known, payload: { wikiId: CITY } });
    expect((await run()).hints).toEqual([]);
  });

  it('keep two things of the same name apart', async () => {
    await entry('Greyport', 'city');
    article(CITY, 'city', 'Greyport');
    await keepApart('c', await hint('name'), keys, me);
    expect((await run()).hints).toEqual([]);
    expect(ofKind('world')).toHaveLength(2);
  });

  it('give the entry the place that was chosen, and keep the other in the article', async () => {
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'region', 'The coast');
    article(TALE, 'building', 'Salt store', { locatedIn: CITY, partOf: { id: GUARD } });
    const asked = await hint('choice');
    await settleChoice('c', asked, asked.options[1], keys, me);
    expect((await run()).hints).toEqual([]);
    expect((await nodeOf('Salt store')).payload.parentId).toBe((await nodeOf('The coast')).id);
    expect(ofKind('wiki').find((row) => row.id === TALE)!.payload.links).toEqual({ partOf: { id: CITY } });
  });

  it('put the rank where it holds', async () => {
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    article(CITY, 'city', 'Greyport');
    article(TALE, 'authority', 'Harbour council', { locatedIn: CITY });
    article(HOLT, 'person', 'Marek Holt', { locatedIn: CITY, memberOf: [GUARD, TALE] }, 'party', { rank: 'Captain' });
    const asked = await hint('choice');
    await settleChoice('c', asked, asked.options[1], keys, me);
    expect((await run()).hints).toEqual([]);
    const [guard, council] = [await nodeOf('Harbour guard'), await nodeOf('Harbour council')];
    expect((await nodeOf('Marek Holt')).ties?.member).toEqual([{ id: guard.id }, { id: council.id, rank: 'Captain' }]);
  });

  it('put a hint away for good', async () => {
    const known = await entry('Harbour guard', 'military');
    await hint('place');
    await putAway('c', 'place', known, keys, me);
    expect((await run()).hints).toEqual([]);
  });

  it('put an entry at a place and into an organization', async () => {
    const city = await entry('Greyport', 'city');
    const guard = await entry('Harbour guard', 'military', { ties: { ...NO_TIES, places: [city], seat: city } });
    await entry('Marek Holt', 'person');
    await connect('c', await hint('place'), city, keys, me);
    await connect('c', await hint('group'), guard, keys, me);
    expect((await nodeOf('Marek Holt')).ties).toEqual({ ...NO_TIES, places: [city], member: [{ id: guard }] });
    expect((await run()).hints).toEqual([]);
  });

  it('change nothing when the entry says something else by now', async () => {
    const [port, fort] = [await entry('Greyport', 'city'), await entry('Old fort', 'city')];
    await entry('Marek Holt', 'person');
    const open = await hint('place');
    await connect('c', open, port, keys, me);
    await expect(connect('c', open, fort, keys, me)).rejects.toBeInstanceOf(ChangedMeanwhileError);
    expect((await nodeOf('Marek Holt')).ties?.places).toEqual([port]);
  });

  it('settle where article and entry disagree, either way', async () => {
    const setUp = async () => {
      Object.assign(server, { rows: [] });
      article(CITY, 'city', 'Greyport');
      const other = await entry('Highmoor', 'city');
      await entry('Harbour guard', 'military', { wikiId: GUARD, ties: { ...NO_TIES, places: [other], seat: other } });
      article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
      return other;
    };
    const other = await setUp();
    await settleClash('c', await hint('clash'), 'entry', keys, me);
    expect((await run()).hints).toEqual([]);
    expect((await nodeOf('Harbour guard')).ties?.places).toEqual([other]);
    await setUp();
    await settleClash('c', await hint('clash'), 'article', keys, me);
    expect((await run()).hints).toEqual([]);
    expect((await nodeOf('Harbour guard')).ties).toMatchObject({ places: [(await nodeOf('Greyport')).id], seat: (await nodeOf('Greyport')).id });
  });

  it('keep a membership secret that only few readers of the article know', () => {
    const node = { payload: { parentId: null }, ties: { ...NO_TIES, member: [{ id: CITY, rank: 'Guard' }] } } as unknown as WorldNode;
    expect(takenOver(node, [{ what: 'member', said: GUARD, counts: null }, { what: 'rank', said: CITY, counts: CITY, ranks: ['Captain', 'Guard'] }]).ties.member).toEqual([{ id: CITY, rank: 'Captain' }, { id: GUARD, secret: true }]);
  });
});

describe('deleting one of the two', () => {
  it('leaves the article without an entry until a DM enters it again', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    await deleteEntryAlone('c', await nodeOf('Greyport'), keys, me);
    expect((await run()).left).toEqual([CITY]);
    expect(ofKind('world')).toEqual([]);
    await enterAgain('c', CITY, keys, me);
    await run();
    expect(ofKind('world')).toHaveLength(1);
  });

  it('is noted before the entry goes, so an interruption brings nothing back', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    const node = await nodeOf('Greyport');
    let left = 2;
    server.fail = () => (--left <= 0 ? new RequestError(503) : null);
    await deleteEntryAlone('c', node, keys, me).catch(() => undefined);
    server.fail = null;
    await deleteEntryAlone('c', node, keys, me);
    await run();
    expect(ofKind('world')).toEqual([]);
  });

  it('gives an article another entry when the one it had goes on without it', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    const node = await nodeOf('Greyport');
    await saveWorldNode({ campaignId: 'c', title: 'Old harbour', type: 'city', parentId: null, visibility: 'party', wikiId: null }, node, keys, me);
    await run();
    expect([...(await nodes()).values()].map(({ payload }) => [payload.title, payload.wikiId])).toEqual(expect.arrayContaining([['Old harbour', null], ['Greyport', CITY]]));
    expect((await run()).changed).toBe(false);
  });

  it('takes the article out of an entry that stays', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    server.rows = rows().filter((row) => row.id !== CITY);
    await letGo('c', await nodeOf('Greyport'), keys, me);
    expect((await nodeOf('Greyport')).payload.wikiId).toBeNull();
  });
});
