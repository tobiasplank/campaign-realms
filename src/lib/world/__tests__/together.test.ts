import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestError, server, type Row } from './contentServer';

vi.mock('../../campaignContent/client', async () => (await import('./contentServer')).contentClient);
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { emptyWikiDoc } from '../../wiki/doc';
import type { WikiLinks } from '../../wiki/entry';
import { deleteWorldNode, loadWorldNodes, saveWorldNode, type SaveWorldOptions, type WorldNode } from '..';
import { changeCampaignRow } from '../campaignRow';
import { hintKey, NO_NOTES, notesPayload, parseWorldNotes, type WorldNotes } from '../notes';
import { OPENED_MAX, OPENED_ROW, parseWorldOpened } from '../opened';
import { letGo } from '../pairs';
import { reconcileWorldLinks } from '../reconcileLinks';
import { reconcileWorldTies } from '../reconcileTies';
import { closeWithArticle } from '../saving';
import { settledStates } from '../settled';
import { bringTogether, changeNotes, entryIdOf } from '../together';
import { NO_TIES, type WorldTies } from '../ties';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CITY, LAND, GUARD, CROWN, HOLT, TALE] = [1, 2, 3, 4, 5, 6].map(id);
const DM_KEY = new Uint8Array(32).fill(7);
const keys = { keys: { dm: { key: DM_KEY, version: 1 }, campaign: { key: DM_KEY, version: 1 } } } as unknown as CampaignKeys;
const playerKeys = { keys: { campaign: { key: DM_KEY, version: 1 } } } as unknown as CampaignKeys;
const me = {} as Identity;
const rows = () => server.rows as Row[];
const ofKind = (kind: string) => rows().filter((row) => row.kind === kind);

const article = (articleId: string, type: string, title: string, links: WikiLinks = {}, visibility = 'party', more: object = {}) => {
  const payload = { v: 1, lineageId: articleId, title, type, links, doc: emptyWikiDoc(), ...more };
  server.rows.push({ id: articleId, kind: 'wiki', visibility, revision: 1, updatedAt: String(++server.clock).padStart(6, '0'), payload, grants: [], rekeyRequired: false } as unknown as Row);
};
const WORDS = { locatedIn: 'Located in', partOf: 'Part of', memberOf: 'Member of' };
const run = () => bringTogether('c', keys, me, 'en', WORDS);
const nodes = async () => new Map((await loadWorldNodes('c', keys, me)).map((node) => [node.payload.title, node]));
const entry = (title: string, type: WorldNode['payload']['type'], more: Partial<{ parentId: string; wikiId: string; visibility: 'party' | 'gm'; ties: WorldTies }> = {}) =>
  saveWorldNode({ campaignId: 'c', title, type, parentId: null, visibility: 'party', ...more }, null, keys, me);
const notes = (): WorldNotes => ({ ...NO_NOTES, ...ofKind('world_secret').map((row) => parseWorldNotes(row.payload)?.wiki).find(Boolean) });

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], clock: 0, dm: true, fail: null, asked: null, wrote: null });
});

describe('articles without an entry', () => {
  it('get one each, with the links they name, and nothing is done twice', async () => {
    article(HOLT, 'person', 'Marek Holt', { locatedIn: CITY, memberOf: [GUARD] }, 'party', { rank: 'Captain', summary: 'Leads the guard.' });
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY, partOf: { id: CROWN } });
    article(CITY, 'city', 'Greyport', { locatedIn: LAND });
    article(LAND, 'region', 'The coast');
    article(CROWN, 'authority', 'Harbour council');
    article(TALE, 'lore', 'The dark lighthouse', { locatedIn: CITY });
    const state = await run();
    const all = await nodes();
    const at = (title: string) => all.get(title)!;
    expect([...all.keys()].sort()).toEqual(['Greyport', 'Harbour council', 'Harbour guard', 'Marek Holt', 'The coast']);
    expect(at('Greyport').payload).toMatchObject({ parentId: at('The coast').id, wikiId: CITY });
    expect(at('Harbour guard').ties).toEqual({ ...NO_TIES, places: [at('Greyport').id], seat: at('Greyport').id, partOf: at('Harbour council').id });
    expect(at('Marek Holt').ties).toEqual({ ...NO_TIES, places: [at('Greyport').id], member: [{ id: at('Harbour guard').id, rank: 'Captain' }] });
    expect(at('Marek Holt').payload.summary).toBe('Leads the guard.');
    expect(at('Marek Holt').id).toBe(await entryIdOf('c', HOLT, DM_KEY));
    // What nobody knows yet is left to a DM; the organizations and persons all have their places
    expect(state?.hints.map(({ kind, id: about }) => [kind, about])).toEqual([['place', at('Harbour council').id]]);
    server.writes = [];
    expect((await run())?.changed).toBe(false);
    expect(server.writes).toEqual([]);
  });

  it('stay for DM roles when the article is not for all members', async () => {
    article(GUARD, 'tribe', 'Smugglers', {}, 'gm');
    article(HOLT, 'person', 'Brask', { memberOf: [GUARD] }, 'selected');
    await run();
    expect(ofKind('world').map((row) => row.visibility)).toEqual(['gm', 'gm']);
    expect(ofKind('world_ties').every((row) => row.visibility === 'gm')).toBe(true);
    server.dm = false;
    expect(await loadWorldNodes('c', playerKeys, me)).toEqual([]);
  });

  it('are finished by the next run after an interruption, without a second entry', async () => {
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    article(HOLT, 'person', 'Marek Holt', { locatedIn: CITY, memberOf: [GUARD] });
    for (let stop = 1; stop < 12; stop++) {
      let left = stop;
      server.fail = () => (--left <= 0 ? new RequestError(503) : null);
      await run().catch(() => undefined);
    }
    server.fail = null;
    await run();
    const all = await nodes();
    expect(ofKind('world')).toHaveLength(3);
    expect(all.get('Marek Holt')!.ties).toEqual({ ...NO_TIES, places: [all.get('Greyport')!.id], member: [{ id: all.get('Harbour guard')!.id }] });
    expect((await run())?.changed).toBe(false);
  });

  it('get one entry when two DMs come at the same moment', async () => {
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    article(HOLT, 'person', 'Marek Holt', { locatedIn: CITY, memberOf: [GUARD] });
    const other = { turn: () => new Promise<void>((resolve) => void setTimeout(resolve, 0)) } as unknown as Identity;
    await Promise.allSettled([run(), bringTogether('c', keys, other, 'en', WORDS)]);
    await run();
    const all = await nodes();
    expect(ofKind('world')).toHaveLength(3);
    expect(all.get('Marek Holt')!.ties?.member).toEqual([{ id: all.get('Harbour guard')!.id }]);
  });

  it('get none again when a DM deleted it', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    const [node] = (await nodes()).values();
    await changeNotes('c', (before) => ({ ...before, left: [...before.left, CITY] }), keys, me);
    await deleteWorldNode('c', node);
    const state = await run();
    expect(ofKind('world')).toEqual([]);
    expect(state?.hints).toMatchObject([{ kind: 'left', id: CITY }]);
  });

  it('get none while something is closed to these keys', async () => {
    article(CITY, 'city', 'Greyport');
    await entry('Elsewhere', 'city');
    rows().find((row) => row.kind === 'world')!.closed = 'no-key';
    await run();
    expect(ofKind('world')).toHaveLength(1);
  });

  it('wait for a DM when an entry has the same name', async () => {
    const known = await entry('greyport ', 'city');
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    const state = await run();
    expect(state?.hints.find(({ kind }) => kind === 'name')).toMatchObject({ id: CITY, node: { id: known } });
    expect(ofKind('world')).toHaveLength(2);
    // Where the guard is waits for the answer, and is taken over then
    expect((await nodes()).get('Harbour guard')!.ties?.places).toEqual([]);
    expect(notes().taken).toEqual([]);
    await changeNotes('c', (before) => ({ ...before, apart: [`${CITY}:${known}`] }), keys, me);
    await run();
    const second = await entryIdOf('c', CITY, DM_KEY);
    expect((await nodes()).get('Harbour guard')!.ties?.places).toEqual([second]);
    expect(notes().taken).toEqual([GUARD]);
  });
});

describe('articles with an entry', () => {
  it('fill what the entry leaves open, once', async () => {
    const [city, port] = [await entry('Greyport', 'city', { wikiId: CITY }), await entry('Salt store', 'building')];
    const guard = await entry('Harbour guard', 'military', { wikiId: GUARD });
    await entry('Marek Holt', 'person', { wikiId: HOLT, ties: { ...NO_TIES, member: [{ id: guard }] } });
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    article(HOLT, 'person', 'Marek Holt', { locatedIn: CITY, partOf: { id: GUARD, rank: 'Captain' } });
    await run();
    const holt = (await nodes()).get('Marek Holt')!;
    expect(holt.ties).toEqual({ ...NO_TIES, places: [city], member: [{ id: guard, rank: 'Captain' }] });
    // Moved in the register afterwards: what the article said counts no more
    await saveWorldNode({ campaignId: 'c', ...holt.payload, visibility: 'party', ties: { ...holt.ties!, places: [port], member: [] } }, holt, keys, me);
    expect((await run())?.changed).toBe(false);
    expect((await nodes()).get('Marek Holt')!.ties).toEqual({ ...NO_TIES, places: [port] });
  });

  it('change nothing where the entry says something else, and a DM is told', async () => {
    const [city, land] = [await entry('Greyport', 'city', { wikiId: CITY }), await entry('The coast', 'region', { wikiId: LAND })];
    const guard = await entry('Harbour guard', 'military', { wikiId: GUARD, ties: { ...NO_TIES, places: [land], seat: land } });
    article(CITY, 'city', 'Greyport');
    article(LAND, 'region', 'The coast');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    const state = await run();
    expect((await nodes()).get('Harbour guard')!.ties?.places).toEqual([land]);
    expect(state?.hints).toMatchObject([{ kind: 'clash', id: GUARD, node: { id: guard }, clashes: [{ what: 'place', said: city, counts: land }] }]);
    await changeNotes('c', (before) => ({ ...before, taken: [...before.taken, GUARD] }), keys, me);
    expect((await run())?.hints).toEqual([]);
  });

  it('tell members nothing that stands only in an article for some of them', async () => {
    const [city, guard] = [await entry('Greyport', 'city', { wikiId: CITY }), await entry('Harbour guard', 'military', { wikiId: GUARD })];
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    await entry('Marek Holt', 'person', { wikiId: HOLT });
    article(HOLT, 'person', 'Marek Holt', { locatedIn: CITY, memberOf: [GUARD] }, 'gm');
    const state = await run();
    expect((await nodes()).get('Marek Holt')!.ties).toEqual(NO_TIES);
    expect(state?.hints.find(({ kind }) => kind === 'clash')).toMatchObject({ clashes: [{ what: 'place', said: city, counts: null }, { what: 'member', said: guard, counts: null }] });
  });

  it('name no target that is not for all their readers once the entry has the link', async () => {
    article(GUARD, 'tribe', 'Smugglers', {}, 'gm');
    article(HOLT, 'person', 'Brask', { memberOf: [GUARD], relations: [{ id: CITY, kind: 'hostile' }] });
    article(CITY, 'city', 'Greyport');
    await run();
    expect(ofKind('wiki').find((row) => row.id === HOLT)!.payload.links).toEqual({ relations: [{ id: CITY, kind: 'hostile' }] });
    const brask = (await nodes()).get('Brask')!;
    expect(brask.ties?.member).toHaveLength(1);
    server.dm = false;
    const [seen] = (await loadWorldNodes('c', playerKeys, me)).filter((node) => node.payload.title === 'Brask');
    expect(seen.ties).toEqual(NO_TIES);
    expect(JSON.stringify(rows().filter((row) => row.visibility !== 'gm').map((row) => row.payload))).not.toContain(await entryIdOf('c', GUARD, DM_KEY));
  });
});

/** Changes the rows on the server once, as another DM would */
const once = (at: (what: string) => boolean, change: () => void) => {
  let done = false;
  return (what: string) => {
    if (done || !at(what)) return;
    done = true;
    change();
  };
};

describe('while another DM goes on', () => {
  const set = (articleId: string, change: Partial<Row>) => {
    server.rows = rows().map((row) => (row.id === articleId ? { ...row, revision: row.revision + 1, ...change } : row));
  };
  const drop = (...ids: string[]) => {
    server.rows = rows().filter((row) => !ids.includes(row.id));
  };

  it('an entry gets the readers its article has when it is made', async () => {
    article(CITY, 'city', 'Greyport');
    // Right after everything was loaded for writing
    let loads = 0;
    server.asked = once((what) => what === 'world_secret' && ++loads === 2, () => set(CITY, { visibility: 'gm' }));
    await run();
    expect(ofKind('world').map((row) => row.visibility)).toEqual(['gm']);
  });

  it('an article that is gone gets none', async () => {
    article(CITY, 'city', 'Greyport');
    let loads = 0;
    server.asked = once((what) => what === 'world_secret' && ++loads === 2, () => drop(CITY));
    await run();
    expect(ofKind('world')).toEqual([]);
  });

  it('a long run notices it on the way', async () => {
    const many = Array.from({ length: 24 }, (_, n) => id(100 + n));
    many.forEach((articleId, n) => article(articleId, 'city', `Village ${n}`));
    let made = 0;
    server.wrote = (row) => {
      if (row.kind !== 'world' || ++made !== 3) return;
      set(many[6], { visibility: 'gm' });
      drop(many[4]);
    };
    const opened: string[] = [];
    const count = server.wrote;
    server.wrote = (row) => {
      if (row.kind === 'world') opened.push(`${row.payload.title}:${row.visibility}`);
      count(row);
    };
    await run();
    expect(ofKind('world')).toHaveLength(23);
    expect(opened).toContain('Village 6:gm');
    expect(opened).not.toContain('Village 6:party');
    expect(opened.some((text) => text.startsWith('Village 4:'))).toBe(false);
  });

  it('what changed in the very moment of the write follows at once', async () => {
    article(CITY, 'city', 'Greyport');
    article(LAND, 'region', 'The coast');
    let made = 0;
    server.wrote = (row) => {
      if (row.kind !== 'world' || ++made !== 1) return;
      server.wrote = null;
      set(CITY, { visibility: 'gm' });
      drop(LAND);
    };
    await run();
    expect(ofKind('world').map((row) => [row.payload.title, row.visibility])).toEqual([['Greyport', 'gm']]);
  });

  it('a run that was cut off is put right by the next one', async () => {
    for (const change of [() => set(CITY, { visibility: 'gm' }), () => set(CITY, { visibility: 'selected' }), () => drop(CITY)]) {
      server.rows = [];
      article(CITY, 'city', 'Greyport');
      server.wrote = (row) => {
        if (row.kind !== 'world') return;
        server.wrote = null;
        change();
        server.asked = () => {
          throw new Error('offline');
        };
      };
      await expect(run()).rejects.toThrow('offline');
      server.asked = null;
      expect(ofKind('world').map((row) => row.visibility)).toEqual(['party']);
      await run();
      expect(ofKind('world').map((row) => [row.visibility, row.revision])).toEqual([['gm', 2]]);
      expect((await run())?.changed).toBe(false);
    }
  });

  it('is put right by whichever run comes first, on every page', async () => {
    // The wiki and the register run `bringTogether` beside the automat, all other pages only the automat
    const links = () => reconcileWorldLinks('c', keys, me);
    const ties = () => reconcileWorldTies('c', keys, me);
    for (const visibility of ['gm', 'selected'])
      for (const order of [[run, links, ties], [links, ties, run], [ties, links, run], [links, ties], [ties, links], [run]]) {
        server.rows = [];
        for (const use of ['world-links', 'world-ties']) settledStates(use).set('c', null);
        article(LAND, 'region', 'The coast');
        article(GUARD, 'military', 'Harbour guard', { locatedIn: LAND });
        await run();
        set(GUARD, { visibility });
        for (const step of order) await step();
        const guard = (await nodes()).get('Harbour guard');
        expect(guard?.visibility).toBe('gm');
        expect(guard?.payload.wikiId).toBe(GUARD);
        server.dm = false;
        expect(JSON.stringify(await loadWorldNodes('c', playerKeys, me))).not.toContain(guard?.id);
        server.dm = true;
        expect(ofKind('world_ties').filter((row) => row.visibility !== 'gm')).toEqual([]);
      }
  });

  it('and leaves an entry open that a DM opened again', async () => {
    article(GUARD, 'military', 'Harbour guard');
    await run();
    set(GUARD, { visibility: 'gm' });
    await reconcileWorldLinks('c', keys, me);
    const node = (await nodes()).get('Harbour guard')!;
    await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: 'party' }, node, keys, me);
    for (const step of [() => reconcileWorldLinks('c', keys, me), () => reconcileWorldTies('c', keys, me), run, () => reconcileWorldLinks('c', keys, me)]) await step();
    expect((await nodes()).get('Harbour guard')?.visibility).toBe('party');
  });

  const automat = async () => {
    for (const use of ['world-links', 'world-ties']) settledStates(use).set('c', null);
    await reconcileWorldLinks('c', keys, me);
    await reconcileWorldTies('c', keys, me);
  };
  const guard = async () => (await nodes()).get('Harbour guard')!;
  const save = async (visibility: 'party' | 'gm', options: SaveWorldOptions = { readers: 'decided' }, change: object = {}) => {
    const node = await guard();
    return saveWorldNode({ campaignId: 'c', ...node.payload, visibility, ...change }, node, keys, me, options);
  };
  const openedNow = () => ofKind('world_secret').flatMap((row) => parseWorldOpened(row.payload)?.opened ?? []);
  const start = async (visibility = 'party') => {
    server.rows = [];
    article(LAND, 'region', 'The coast');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: LAND }, visibility);
    await run();
  };

  it('an entry follows its article also after it was changed, whoever reads the article then', async () => {
    for (const visibility of ['gm', 'selected', null])
      for (const steps of [[automat, run], [run, automat]]) {
        await start();
        await save('party', undefined, { summary: 'Keeps the quays quiet.' });
        await save('party', { readers: 'silent' }, { summary: 'Watches the quays.' });
        if (visibility) set(GUARD, { visibility });
        else drop(GUARD);
        for (const step of steps) await step();
        expect((await guard()).visibility).toBe('gm');
        expect(ofKind('world_ties').filter((row) => row.visibility !== 'gm')).toEqual([]);
      }
  });

  it('one a DM opened stays open whatever happens to its article', async () => {
    for (const first of ['gm', 'selected'])
      for (const then of ['gm', 'selected', 'party', null])
        for (const steps of [[automat, run], [run, automat]]) {
          await start(first);
          expect((await guard()).visibility).toBe('gm');
          await save('party');
          for (const step of steps) await step();
          set(GUARD, { visibility: 'party' });
          for (const step of steps) await step();
          if (then) set(GUARD, { visibility: then });
          else drop(GUARD);
          for (const step of steps) await step();
          expect((await guard()).visibility).toBe('party');
          expect((await run())?.changed).toBe(false);
        }
  });

  it('and follows it again once it was for DM roles', async () => {
    await start('selected');
    await save('party');
    expect(openedNow()).toHaveLength(1);
    await save('gm');
    expect(openedNow()).toEqual([]);
    // The article is opened in its form and the entry goes with it; what was left over counts no more
    await changeCampaignRow(OPENED_ROW, 'c', () => ofKind('world').map((row) => row.id), keys, me);
    set(GUARD, { visibility: 'party' });
    await save('party', { readers: 'silent' });
    expect(openedNow()).toHaveLength(1);
    expect(openedNow()).not.toContain((await guard()).id);
    set(GUARD, { visibility: 'selected' });
    await automat();
    expect((await guard()).visibility).toBe('gm');
  });

  it('is noted before it opens', async () => {
    await start('selected');
    server.writes = [];
    await save('party');
    expect(server.writes.slice(0, 2)).toEqual(['world_secret', 'world']);
  });

  it('the note stays when another DM was faster', async () => {
    // One that was opened already, and not the last one noted
    await start('selected');
    await save('party');
    const { id: node } = await guard();
    await changeCampaignRow(OPENED_ROW, 'c', (before) => [...before, ofKind('world').find((row) => row.id !== node)!.id], keys, me);
    const old = await guard();
    set(node, {});
    await expect(saveWorldNode({ campaignId: 'c', ...old.payload, visibility: 'party' }, old, keys, me, { readers: 'decided' })).rejects.toMatchObject({ status: 409 });
    expect(openedNow()).toContain(node);
    await automat();
    expect((await guard()).visibility).toBe('party');
  });

  it('two DMs who open one at the same moment share the note', async () => {
    await start('selected');
    const old = await guard();
    const open = () => saveWorldNode({ campaignId: 'c', ...old.payload, visibility: 'party' }, old, keys, me, { readers: 'decided' });
    // The other one stores between the note of the first and its entry
    server.wrote = async ({ kind }) => {
      if (kind !== 'world_secret') return;
      server.wrote = null;
      await open();
    };
    await expect(open()).rejects.toMatchObject({ status: 409 });
    expect(openedNow()).toEqual([old.id]);
    await automat();
    expect((await guard()).visibility).toBe('party');
  });

  it('a note that was cleared returns when the entry could not be stored', async () => {
    await start('selected');
    const old = await guard();
    await changeCampaignRow(OPENED_ROW, 'c', () => [old.id], keys, me);
    const noted = await guard();
    set(GUARD, { visibility: 'party' });
    set(old.id, {});
    await expect(saveWorldNode({ campaignId: 'c', ...noted.payload, visibility: 'party' }, noted, keys, me, { readers: 'silent' })).rejects.toMatchObject({ status: 409 });
    expect(openedNow()).toEqual([old.id]);
  });

  it('a run that read the entry before a DM decided can not close it', async () => {
    await start();
    set(GUARD, { visibility: 'selected' });
    const old = await guard();
    await save('party');
    await expect(closeWithArticle('c', old, keys, me)).rejects.toMatchObject({ status: 409 });
    expect((await guard()).visibility).toBe('party');
  });

  it('is opened only by who can note it', async () => {
    await start('selected');
    await expect(save('party', { rowLocked: true })).rejects.toThrow('hidden-links');
    expect((await guard()).visibility).toBe('gm');
    set(GUARD, { visibility: 'party' });
    await save('party', { rowLocked: true });
    expect((await guard()).visibility).toBe('party');
  });

  it('members never receive who opened what, and the note is read strictly', async () => {
    await start('selected');
    await save('party');
    expect(ofKind('world_secret').every((row) => row.visibility === 'gm')).toBe(true);
    expect(parseWorldOpened({ v: 1, opened: [CITY] })).toEqual({ v: 1, opened: [CITY] });
    for (const wrong of [null, { v: 2, opened: [] }, { v: 1 }, { v: 1, opened: [CITY, CITY] }, { v: 1, opened: ['x'] }, { v: 1, opened: [1] }, { v: 1, opened: [], more: 1 }, { v: 1, opened: Array.from({ length: OPENED_MAX + 1 }, (_, n) => id(n)) }]) expect(parseWorldOpened(wrong)).toBeNull();
    expect(OPENED_ROW.payload(Array.from({ length: OPENED_MAX + 1 }, (_, n) => id(n)))).toMatchObject({ opened: { length: OPENED_MAX } });
  });

  it('also after a change of the DM key', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    set(CITY, { visibility: 'gm' });
    await bringTogether('c', { keys: { ...keys.keys, dm: { key: new Uint8Array(32).fill(8), version: 2 } } } as unknown as CampaignKeys, me, 'en', WORDS);
    expect(ofKind('world').map((row) => row.visibility)).toEqual(['gm']);
  });

  it('what a DM decided about the readers of an entry stays', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    set(CITY, { visibility: 'gm' });
    await run();
    const node = (await nodes()).get('Greyport')!;
    await saveWorldNode({ campaignId: 'c', ...node.payload, visibility: 'party' }, node, keys, me);
    expect((await run())?.changed).toBe(false);
    expect(ofKind('world').map((row) => row.visibility)).toEqual(['party']);
    // An entry with an id of its own was made by hand
    server.rows = [];
    const own = await entry('The coast', 'region', { wikiId: LAND });
    article(LAND, 'region', 'The coast', {}, 'gm');
    await run();
    expect(rows().find((row) => row.id === own)?.visibility).toBe('party');
  });

  it('an entry whose article alone is deleted stays open, wherever that is cut off', async () => {
    article(CITY, 'city', 'Greyport');
    await run();
    await letGo('c', (await nodes()).get('Greyport')!, keys, me);
    await run();
    drop(CITY);
    await run();
    expect(ofKind('world').map((row) => [row.visibility, row.payload.wikiId ?? null])).toEqual([['party', null]]);
  });

  it('an entry deleted while everything loads is not made again', async () => {
    article(CITY, 'city', 'Greyport');
    article(LAND, 'region', 'The coast');
    await run();
    const node = (await nodes()).get('Greyport')!;
    // Something to do, so the run loads for writing
    article(GUARD, 'military', 'Harbour guard');
    let loads = 0;
    server.asked = once(
      (what) => what.startsWith('world,') && ++loads === 2,
      () => {
        const row = ofKind('world_secret')[0];
        const noted = notesPayload({ ...notes(), left: [CITY] });
        if (row) set(row.id, { payload: noted as unknown as Record<string, unknown> });
        else server.rows.push({ id: TALE, kind: 'world_secret', visibility: 'gm', revision: 1, updatedAt: '9', payload: noted, grants: [], rekeyRequired: false } as unknown as Row);
        drop(node.id);
      },
    );
    await run();
    expect(ofKind('world').map((row) => row.payload.title).sort()).toEqual(['Harbour guard', 'The coast']);
  });

  it('two DMs with different versions of the DM key leave one entry, and what named the other names it', async () => {
    article(CITY, 'city', 'Greyport');
    article(GUARD, 'military', 'Harbour guard', { locatedIn: CITY });
    const newer = { keys: { ...keys.keys, dm: { key: new Uint8Array(32).fill(8), version: 2 } } } as unknown as CampaignKeys;
    const slow = { turn: () => new Promise<void>((resolve) => void setTimeout(resolve, 0)) } as unknown as Identity;
    await Promise.allSettled([bringTogether('c', keys, slow, 'en', WORDS), bringTogether('c', newer, slow, 'en', WORDS)]);
    await run();
    expect(ofKind('world')).toHaveLength(2);
    const all = await nodes();
    expect(all.get('Harbour guard')!.ties?.places).toEqual([all.get('Greyport')!.id]);
  });
});

describe('what an entry has no room for', () => {
  const linksOf = (articleId: string) => rows().find((row) => row.id === articleId)!.payload.links;
  const asked = (state: Awaited<ReturnType<typeof run>>) => state!.hints.flatMap((hint) => (hint.kind === 'choice' ? [{ id: hint.id, slot: hint.slot, options: hint.options }] : []));

  it('stays in the article, and a DM is asked which place counts', async () => {
    article(LAND, 'region', 'The coast');
    article(CITY, 'city', 'Greyport');
    article(CROWN, 'authority', 'Harbour council');
    article(TALE, 'building', 'Salt store', { locatedIn: CITY, partOf: { id: LAND }, memberOf: [CROWN] });
    const state = await run();
    const all = await nodes();
    expect(all.get('Salt store')!.payload.parentId).toBe(all.get('Greyport')!.id);
    expect(linksOf(TALE)).toMatchObject({ partOf: { id: LAND }, memberOf: [CROWN] });
    expect(asked(state)).toEqual([{ id: TALE, slot: 'place', options: [all.get('Greyport')!.id, all.get('The coast')!.id] }]);
    expect((await run())?.changed).toBe(false);
  });

  it('is asked for organizations above and for the rank', async () => {
    article(GUARD, 'military', 'Harbour guard');
    article(CROWN, 'authority', 'Harbour council');
    article(TALE, 'tribe', 'Smugglers', { memberOf: [GUARD, CROWN] });
    article(HOLT, 'person', 'Marek Holt', { memberOf: [GUARD, CROWN] }, 'party', { rank: 'Captain' });
    const state = await run();
    const all = await nodes();
    const both = [all.get('Harbour guard')!.id, all.get('Harbour council')!.id];
    expect(asked(state).sort((a, b) => (a.slot < b.slot ? -1 : 1))).toEqual([
      { id: TALE, slot: 'above', options: both },
      { id: HOLT, slot: 'rank', options: both },
    ]);
    expect(linksOf(TALE)).toEqual({ memberOf: [GUARD, CROWN] });
  });

  it('goes to where only Dungeon Masters read it when its target is not for all readers', async () => {
    article(CROWN, 'authority', 'Harbour council', {}, 'gm');
    article(CITY, 'city', 'Greyport', { partOf: { id: CROWN, rank: 'Outpost' }, relations: [{ id: LAND, kind: 'hostile' }] });
    article(LAND, 'region', 'The coast');
    await run();
    expect(linksOf(CITY)).toEqual({ relations: [{ id: LAND, kind: 'hostile' }] });
    const [passage] = ofKind('wiki_fragment');
    expect(passage).toMatchObject({ visibility: 'gm', payload: { entryId: CITY, part: 'links', audience: 'gm', relations: [{ id: CROWN, kind: 'custom', label: 'Part of, Outpost' }] } });
    expect((await run())?.changed).toBe(false);
  });

  it('is never lost when that is interrupted, and stands there once', async () => {
    article(CROWN, 'authority', 'Harbour council', {}, 'gm');
    article(CITY, 'city', 'Greyport', { memberOf: [CROWN] });
    let wiki = 0;
    server.fail = (what) => (what === 'wiki' && ++wiki === 1 ? new RequestError(503) : null);
    await run();
    expect([linksOf(CITY), ofKind('wiki_fragment').length]).toEqual([{ memberOf: [CROWN] }, 1]);
    server.fail = null;
    await run();
    expect(linksOf(CITY)).toEqual({});
    expect(ofKind('wiki_fragment').map((row) => row.payload.relations)).toEqual([[{ id: CROWN, kind: 'custom', label: 'Member of' }]]);
  });
});

describe('what DM roles decided', () => {
  it('is read strictly', () => {
    const wiki = { apart: [`${CITY}:${LAND}`], left: [GUARD], taken: [HOLT], quiet: [hintKey('place', LAND)] };
    expect(parseWorldNotes({ v: 1, wiki })).toEqual({ v: 1, wiki });
    expect(parseWorldNotes(notesPayload(NO_NOTES))).toEqual({ v: 1, wiki: {} });
    for (const wrong of [{ later: [GUARD] }, { left: [] }, { left: ['x'] }, { left: [GUARD, GUARD] }, { apart: [CITY] }, { quiet: [`other:${CITY}`] }, { quiet: ['place:x'] }]) expect(parseWorldNotes({ v: 1, wiki: wrong })).toBeNull();
    expect(parseWorldNotes({ v: 1, wiki, more: 1 })).toBeNull();
    expect(parseWorldNotes({ v: 2, wiki })).toBeNull();
  });

  it('keeps what another DM noted at the same moment', async () => {
    const add = (entry: string) => (before: WorldNotes) => ({ ...before, left: [...before.left, entry] });
    const other = { turn: () => new Promise<void>((resolve) => void setTimeout(resolve, 0)) } as unknown as Identity;
    await Promise.all([changeNotes('c', add(CITY), keys, other), changeNotes('c', add(LAND), keys, me)]);
    expect([...notes().left].sort()).toEqual([CITY, LAND]);
  });

  it('is in a row players never receive', async () => {
    await changeNotes('c', () => ({ ...NO_NOTES, quiet: [hintKey('group', HOLT)] }), keys, me);
    expect(rows().map((row) => row.visibility)).toEqual(['gm']);
  });
});
