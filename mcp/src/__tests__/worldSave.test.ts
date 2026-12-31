/** Carrying out a plan for the world register against a small server: what stands after a failure, who reads what meanwhile, and articles */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RequestError, server, type Row } from '../../../src/lib/world/__tests__/contentServer';

const { wiki } = vi.hoisted(() => ({ wiki: { items: [] as unknown[], saved: [] as { title: string }[] } }));
vi.mock('../../../src/lib/campaignContent/client', async () => (await import('../../../src/lib/world/__tests__/contentServer')).contentClient);
vi.mock('../../../src/lib/campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../../src/lib/world/characters', async (original) => ({ ...(await original<object>()), loadWorldCharacters: async () => [] }));
vi.mock('../../../src/lib/wiki/store', async (original) => ({
  ...(await original<object>()),
  loadWiki: async () => ({ items: wiki.items, fragmentIds: new Set() }),
  fetchWikiRecipients: async () => ({}),
  saveWikiEntry: async ({ payload }: { payload: { title: string } }) => void wiki.saved.push(payload),
}));

import { loadWorldNodes } from '../../../src/lib/world';
import type { OpenCampaign } from '../session';
import { applyWorld, loadWorldState, parseWorldItems, planWorld } from '../tools/worldPlan';

const KEY = new Uint8Array(32).fill(7);
const ARTICLE = '01900000-0000-7000-8000-000000000009';
const open = { summary: { id: 'c', role: 'dm', modules: { codex: true } }, keys: { keys: { dm: { key: KEY, version: 1 }, campaign: { key: KEY, version: 1 } } }, identity: {} } as unknown as OpenCampaign;
const at = (index: number) => `entries[${index}]`;
const planOf = async (entries: Record<string, unknown>[]) => {
  const problems: string[] = [];
  const plan = planWorld(parseWorldItems(entries, problems, at), await loadWorldState(open), true, 'generated', at);
  return { ...plan, problems: [...problems, ...plan.problems] };
};
const save = async (entries: Record<string, unknown>[]) => {
  const plan = await planOf(entries);
  const [report, failed]: [string[], string[]] = [[], []];
  if (plan.problems.length === 0) await applyWorld(open, plan, 'generated', report, failed);
  return { ...plan, report, failed };
};
const nodeOf = async (title: string) => (await loadWorldNodes('c', open.keys, open.identity)).find((node) => node.payload.title === title);
const rows = () => server.rows as Row[];
const article = (visibility: string, title: string) => {
  wiki.items = [{ id: ARTICLE, visibility, payload: { title, type: 'building' } }];
  server.rows.push({ id: ARTICLE, kind: 'wiki', visibility, revision: 1, updatedAt: '0', payload: { title, type: 'building' } });
};

const GUILD = { key: 'guild', title: 'Guild', type: 'organization', ranks: ['Head', 'Member'] };
const HOLT = { title: 'Holt', type: 'person', memberOf: [{ id: 'guild', rank: 'Head' }] };

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], clock: 0, dm: true, fail: null, asked: null, wrote: null });
  Object.assign(wiki, { items: [], saved: [] });
  vi.useRealTimers();
});

describe('a call that is interrupted', () => {
  it('gives an entry what it belongs to once more under the same id', async () => {
    let failures = 1;
    server.fail = (what) => (what === 'world_ties' && failures-- > 0 ? new RequestError(500) : null);
    const { failed } = await save([GUILD, HOLT]);
    expect(failed).toEqual([]);
    expect((await nodeOf('Guild'))?.ties?.ranks).toEqual(['Head', 'Member']);
    expect(rows().filter((row) => row.kind === 'world')).toHaveLength(2);
  });

  it('names the entry that is not complete, and the same call again says what it lacks', async () => {
    server.fail = (what) => (what === 'world_ties' ? new RequestError(500) : null);
    const { report, failed } = await save([GUILD, HOLT]);
    const guild = await nodeOf('Guild');
    expect(report.join()).toMatch(/is not complete/);
    expect(failed.join()).toContain(`"id": "${guild?.id}"`);
    expect(failed.join()).toMatch(/allowDuplicate/);
    server.fail = null;
    expect((await save([GUILD, HOLT])).report.join()).toMatch(/exists already, not changed.*does not have what this call gives in ranks/);
    expect((await save([{ ...GUILD, id: guild?.id }])).failed).toEqual([]);
    expect((await nodeOf('Guild'))?.ties?.ranks).toEqual(['Head', 'Member']);
    expect(rows().filter((row) => row.kind === 'world')).toHaveLength(2);
    // Whole now: the same call has nothing to add
    expect((await save([GUILD, HOLT])).report.join()).not.toMatch(/does not have/);
  });

  it('says that nothing of an entry is there when it was refused at once', async () => {
    server.fail = (what) => (what === 'world' ? new RequestError(500) : null);
    expect((await save([GUILD])).failed.join()).toMatch(/it was not written/);
    expect(rows()).toEqual([]);
  });
});

describe('who reads what', () => {
  it('counts the persons of the same call for the ranks members would read', async () => {
    const guild = { ...GUILD, visibility: 'party' };
    expect((await planOf([guild, HOLT])).problems.join()).toMatch(/would read "Head" in "ranks"/);
    expect((await planOf([guild, { ...HOLT, visibility: 'party' }])).problems).toEqual([]);
    expect((await planOf([{ ...guild, ranks: ['Member'] }, HOLT])).problems).toEqual([]);
    await save([guild]);
    const { id } = (await nodeOf('Guild'))!;
    expect((await planOf([{ id, key: 'guild', ranks: ['Head', 'Member', 'Spy'] }, { ...HOLT, memberOf: [{ id: 'guild', rank: 'Spy' }] }])).problems.join()).toMatch(/"Spy"/);
    // Read by all already
    expect((await planOf([{ id, key: 'guild', ranks: ['Member', 'Head'] }, HOLT])).problems).toEqual([]);
  });

  it('is asked again while many entries are written', async () => {
    const { ids } = await save([{ key: 'mill', title: 'Mill', type: 'building', visibility: 'party' }]);
    vi.useFakeTimers({ toFake: ['Date'] });
    server.wrote = (row) => {
      server.wrote = null;
      vi.setSystemTime(Date.now() + 4_000);
      for (const other of rows()) if (other.id === ids.get('mill') && other !== row) other.visibility = 'gm';
    };
    const { failed } = await save([
      { title: 'Port', type: 'city', visibility: 'party' },
      { title: 'Room', type: 'building', parentId: ids.get('mill'), visibility: 'party' },
    ]);
    expect(failed.join()).toMatch(/not written.*just changed who reads/);
    expect(await nodeOf('Room')).toBeUndefined();
  });
});

describe('when it can\'t be asked who reads what', () => {
  it('stops and says what is written already', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const plan = await planOf([{ title: 'Port', type: 'city' }, { title: 'Mill', type: 'building' }]);
    server.wrote = () => {
      vi.setSystemTime(Date.now() + 4_000);
      server.asked = (what) => {
        if (what === 'outline') throw new RequestError(503);
      };
    };
    const [report, failed]: [string[], string[]] = [[], []];
    expect(await applyWorld(open, plan, 'generated', report, failed)).toBe(false);
    expect(report).toHaveLength(1);
    expect(failed.join()).toMatch(/not written, since it could not be checked.*What is listed as written stays/);
    expect(rows().filter((row) => row.kind === 'world')).toHaveLength(1);
  });
});

describe('the article of an entry', () => {
  const linked = async (visibility: 'gm' | 'party', readers: string) => {
    const { ids } = await save([{ key: 'mill', title: 'Mill', type: 'building', visibility }]);
    article(readers, 'Mill');
    for (const row of rows()) if (row.id === ids.get('mill')) row.payload = { ...row.payload, wikiId: ARTICLE };
    return ids.get('mill');
  };

  it('follows a new name only where no more members read it than the entry', async () => {
    const id = await linked('gm', 'party');
    expect((await save([{ id, title: 'Old mill' }])).report.join()).toMatch(/keeps its name and type/);
    expect(wiki.saved).toEqual([]);
    wiki.items = [{ id: ARTICLE, visibility: 'gm', payload: { title: 'Old mill', type: 'building' } }];
    await save([{ id, title: 'Mill' }]);
    expect(wiki.saved).toEqual([{ title: 'Mill', type: 'building' }]);
  });

  it('counts as none when it is gone', async () => {
    const id = await linked('party', 'party');
    expect((await planOf([{ id, article: 'Old stones.' }])).problems.join()).toMatch(/already has the codex article/);
    server.rows = rows().filter((row) => row.id !== ARTICLE);
    const { problems, failed } = await save([{ id, article: 'Old stones.' }]);
    expect([...problems, ...failed]).toEqual([]);
    expect((await nodeOf('Mill'))?.payload.wikiId).not.toBe(ARTICLE);
    expect(wiki.saved).toHaveLength(1);
  });
});
