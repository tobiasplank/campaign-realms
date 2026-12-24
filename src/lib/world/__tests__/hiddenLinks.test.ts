/**
 * Saving, loading and bringing in line of links players must not see
 * (index.ts, reconcileLinks.ts), against a small server in memory that
 * checks versions like the real one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface Row {
  id: string;
  kind: string;
  visibility: string;
  revision: number;
  updatedAt: string;
  payload: Record<string, unknown>;
  /** Why it can't be opened */
  closed?: string;
}

const { server, RequestError } = vi.hoisted(() => ({
  server: { rows: [] as unknown[], writes: [] as string[], clock: 0, dm: true, fail: null as null | ((write: string) => unknown) },
  RequestError: class extends Error {
    readonly status: number;
    constructor(status: number) {
      super('');
      this.status = status;
    }
  },
}));
const rows = () => server.rows as Row[];

vi.mock('../../campaignContent/client', () => {
  const list = () => server.rows as Row[];
  const readable = () => list().filter((row) => server.dm || row.visibility !== 'gm');
  const write = (text: string) => {
    const problem = server.fail?.(text);
    if (problem) throw problem;
    server.writes.push(text);
  };
  const outline = async () => readable().map(({ id, kind, visibility }) => ({ id, kind, visibility, rekeyRequired: false }));
  return {
    ContentRequestError: RequestError,
    fetchContentOutline: outline,
    requestContentOutline: outline,
    fetchCampaignContent: async (_campaign: string, kinds: string[]) =>
      readable()
        .filter((row) => kinds.includes(row.kind))
        .map((row) => ({ ...row }))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
      if (row.closed) return { ok: false, reason: row.closed };
      const parsed = kinds[row.kind](row.payload);
      return parsed.ok ? { ok: true, value: { kind: row.kind, payload: parsed.value }, handle: { id: row.id, revision: row.revision, visibility: row.visibility } } : { ok: false, reason: 'damaged' };
    },
    saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; payload: Record<string, unknown>; id?: string; previous?: { id: string; revision: number } }) => {
      const id = input.previous?.id ?? input.id!;
      const known = list().find((row) => row.id === id);
      if ((known?.revision ?? 0) !== (input.previous?.revision ?? 0)) throw new RequestError(409);
      write(`${input.kind}`);
      const row: Row = { id, kind: input.kind, visibility: input.visibility, revision: (known?.revision ?? 0) + 1, updatedAt: String(++server.clock).padStart(6, '0'), payload: input.payload };
      server.rows = [...list().filter((other) => other.id !== id), row];
      return { id, revision: row.revision, visibility: row.visibility };
    },
    deleteCampaignContent: async (_campaign: string, id: string) => {
      if (!list().some((row) => row.id === id)) throw new RequestError(404);
      write('delete');
      server.rows = list().filter((row) => row.id !== id);
    },
  };
});
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));

import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';
import { deleteWorldNode, importWorldNodes, loadWorldNodes, loadWorldSecrets, saveWorldNode, type WorldNode, type WorldNodeInput } from '..';
import { reconcileWorldLinks } from '../reconcileLinks';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CITY, LAIR, KINGDOM, ARTICLE, SECRET_ARTICLE] = [1, 2, 3, 4, 5].map(id);
const me = {} as Identity;
const dm = { keys: { dm: {} } } as unknown as CampaignKeys;
const player = { keys: {} } as unknown as CampaignKeys;

const put = (row: Partial<Row> & Pick<Row, 'id' | 'kind' | 'visibility'>, payload: Record<string, unknown> = {}) => {
  server.rows.push({ revision: 1, updatedAt: String(++server.clock).padStart(6, '0'), payload, ...row });
};
const entry = (nodeId: string, visibility: string, links: { parentId?: string | null; wikiId?: string | null } = {}) =>
  put({ id: nodeId, kind: 'world', visibility }, { v: 1, title: `Entry ${nodeId.slice(-1)}`, type: 'city', parentId: null, summary: '', wikiId: null, ...links });
const linksRow = (rowId: string, worldId: string, links: { parentId?: string; wikiId?: string }) => put({ id: rowId, kind: 'world_secret', visibility: 'gm' }, { v: 1, worldId, ...links });
const row = (rowId: string) => rows().find((item) => item.id === rowId)!;
const openTo = (rowId: string, visibility: string) => {
  row(rowId).visibility = visibility;
};
const secretRows = () => rows().filter((item) => item.kind === 'world_secret');
const links = (node: WorldNode | undefined) => [node?.payload.parentId, node?.payload.wikiId];
const load = async (keys: CampaignKeys, nodeId: string) => {
  server.dm = keys === dm;
  const node = (await loadWorldNodes('c', keys, me)).find((item) => item.id === nodeId);
  server.dm = true;
  return node;
};
const change = (node: WorldNode | null, input: Partial<WorldNodeInput>) =>
  saveWorldNode({ campaignId: 'c', title: 'Reedport', type: 'city', parentId: null, visibility: 'party', ...node?.payload, ...input } as WorldNodeInput, node, dm, me);
const reconcile = () => reconcileWorldLinks('c', dm, me);
/** Everything players' browsers receive */
const playersReceive = () => JSON.stringify(rows().filter((item) => item.visibility !== 'gm').map((item) => item.payload));

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], clock: 0, dm: true, fail: null });
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  entry(LAIR, 'gm');
  entry(KINGDOM, 'party');
  put({ id: ARTICLE, kind: 'wiki', visibility: 'party' });
  put({ id: SECRET_ARTICLE, kind: 'wiki', visibility: 'gm' });
});

describe('saving an entry', () => {
  it('keeps the ids of hidden places and articles from players, and shows them to DM roles', async () => {
    const node = await change(null, { parentId: LAIR, wikiId: SECRET_ARTICLE });
    expect(playersReceive()).not.toContain(LAIR);
    expect(playersReceive()).not.toContain(SECRET_ARTICLE);
    expect(links(await load(dm, node))).toEqual([LAIR, SECRET_ARTICLE]);
    expect(links(await load(player, node))).toEqual([null, null]);
    expect(server.writes).toEqual(['world_secret', 'world']);
  });

  it('writes no second row where nothing is hidden', async () => {
    const node = await change(null, { parentId: KINGDOM, wikiId: ARTICLE });
    expect(secretRows()).toEqual([]);
    expect(links(await load(player, node))).toEqual([KINGDOM, ARTICLE]);
    await change(null, { parentId: LAIR, visibility: 'gm' });
    expect(secretRows()).toEqual([]);
  });

  it('moves an entry out of hiding with the entry first, and back with the row first', async () => {
    const node = await change(null, { parentId: LAIR });
    server.writes = [];
    await change((await load(dm, node))!, { parentId: KINGDOM });
    expect(server.writes).toEqual(['world', 'delete']);
    expect(links(await load(player, node))[0]).toBe(KINGDOM);
    server.writes = [];
    await change((await load(dm, node))!, { parentId: LAIR });
    expect(server.writes).toEqual(['world_secret', 'world']);
    expect(playersReceive()).not.toContain(LAIR);
  });

  it('forgets a hidden link the DM removes', async () => {
    const node = await change(null, { parentId: LAIR });
    await change((await load(dm, node))!, { parentId: null });
    expect(secretRows()).toEqual([]);
    expect(links(await load(dm, node))[0]).toBeNull();
  });

  it('keeps hidden links over a save that changes something else', async () => {
    const node = await change(null, { parentId: LAIR, wikiId: SECRET_ARTICLE });
    await change((await load(dm, node))!, { title: 'Reedport the Old' });
    expect(links(await load(dm, node))).toEqual([LAIR, SECRET_ARTICLE]);
    expect(secretRows()).toHaveLength(1);
  });

  it('takes the hidden links back when the entry was changed by another DM', async () => {
    entry(CITY, 'party', { parentId: KINGDOM });
    const stale = (await load(dm, CITY))!;
    await change((await load(dm, CITY))!, { parentId: null });
    await expect(change(stale, { parentId: LAIR })).rejects.toMatchObject({ status: 409 });
    expect(secretRows()).toEqual([]);
    expect(links(await load(dm, CITY))[0]).toBeNull();
  });

  it('gives a removed hidden link back when the entry could not be stored', async () => {
    const node = await change(null, { parentId: LAIR });
    const stale = (await load(dm, node))!;
    row(node).revision++;
    await expect(change(stale, { parentId: null })).rejects.toMatchObject({ status: 409 });
    expect(links(await load(dm, node))[0]).toBe(LAIR);
  });

  it('loses nothing when the connection breaks between the two writes', async () => {
    entry(CITY, 'party', { parentId: LAIR });
    server.fail = (write) => (write === 'world' ? new Error('offline') : null);
    await expect(change((await load(dm, CITY))!, {})).rejects.toThrow('offline');
    expect(links(await load(dm, CITY))[0]).toBe(LAIR);
    expect(secretRows()).toHaveLength(1);
  });

  it('counts as saved when only the clearing afterwards fails', async () => {
    const node = await change(null, { parentId: LAIR });
    server.fail = (write) => (write === 'delete' ? new RequestError(403) : null);
    await change((await load(dm, node))!, { parentId: KINGDOM });
    expect(links(await load(dm, node))[0]).toBe(KINGDOM);
    server.fail = null;
    await reconcile();
    expect(secretRows()).toEqual([]);
  });

  it('imports with parents that come later in the same run', async () => {
    const input = (nodeId: string, visibility: 'party' | 'gm', parentId: string | null): WorldNodeInput => ({ campaignId: 'c', id: nodeId, title: 'x', type: 'city', parentId, visibility });
    let stored = 0;
    await importWorldNodes('c', [input(id(11), 'party', id(12)), input(id(12), 'gm', null), input(id(13), 'party', id(14)), input(id(14), 'party', null)], dm, me, () => stored++);
    expect(stored).toBe(4);
    expect(playersReceive()).not.toContain(id(12));
    expect(links(await load(dm, id(11)))[0]).toBe(id(12));
    expect(links(await load(player, id(13)))[0]).toBe(id(14));
  });

  it('deletes the hidden links with the entry, and leaves the links of persons apart', async () => {
    const node = await change(null, { parentId: LAIR });
    put({ id: id(20), kind: 'world_secret', visibility: 'gm' }, { v: 1, worldId: node, npcId: id(21), statBlock: null });
    expect((await loadWorldSecrets('c', dm, me)).get(node)?.payload.npcId).toBe(id(21));
    await deleteWorldNode('c', (await load(dm, node))!);
    expect(secretRows().map((item) => item.id)).toEqual([id(20)]);
  });
});

describe('reading an entry', () => {
  it('does not tell players of an article only others read', async () => {
    put({ id: id(6), kind: 'wiki', visibility: 'selected' });
    entry(CITY, 'party', { wikiId: id(6) });
    expect(links(await load(player, CITY))[1]).toBe(id(6));
    // For the others the row does not exist
    server.rows = rows().filter((item) => item.id !== id(6));
    expect(links(await load(player, CITY))[1]).toBeNull();
    expect(links(await load(dm, CITY))[1]).toBe(id(6));
  });

  it('takes each link from the newest row that names it', async () => {
    entry(CITY, 'party');
    linksRow(id(31), CITY, { parentId: KINGDOM, wikiId: SECRET_ARTICLE });
    linksRow(id(32), CITY, { parentId: LAIR });
    expect(links(await load(dm, CITY))).toEqual([LAIR, SECRET_ARTICLE]);
    await reconcile();
    expect(secretRows().map((item) => item.payload)).toEqual([{ v: 1, worldId: CITY, parentId: LAIR, wikiId: SECRET_ARTICLE }]);
  });
});

describe('bringing entries in line', () => {
  it('takes stored entries apart once, and touches no other', async () => {
    entry(CITY, 'party', { parentId: LAIR, wikiId: SECRET_ARTICLE });
    entry(id(7), 'party', { parentId: KINGDOM, wikiId: ARTICLE });
    entry(id(8), 'gm', { parentId: LAIR });
    expect(await reconcile()).toBe(1);
    expect(playersReceive()).not.toContain(LAIR);
    expect(links(await load(dm, CITY))).toEqual([LAIR, SECRET_ARTICLE]);
    expect([row(id(7)).revision, row(id(8)).revision]).toEqual([1, 1]);
    server.writes = [];
    expect(await reconcile()).toBe(0);
    expect(await reconcile()).toBe(0);
    expect(server.writes).toEqual([]);
  });

  it('follows a place and an article that become hidden and are opened up again', async () => {
    entry(CITY, 'party', { parentId: KINGDOM, wikiId: ARTICLE });
    await reconcile();
    openTo(KINGDOM, 'gm');
    openTo(ARTICLE, 'gm');
    await reconcile();
    expect(playersReceive()).not.toContain(KINGDOM);
    expect(playersReceive()).not.toContain(ARTICLE);
    expect(links(await load(dm, CITY))).toEqual([KINGDOM, ARTICLE]);
    openTo(ARTICLE, 'party');
    await reconcile();
    expect(links(await load(player, CITY))).toEqual([null, ARTICLE]);
    openTo(KINGDOM, 'party');
    await reconcile();
    expect(links(await load(player, CITY))).toEqual([KINGDOM, ARTICLE]);
    expect(secretRows()).toEqual([]);
  });

  it('knows an unreadable place from a deleted one', async () => {
    entry(CITY, 'party', { parentId: LAIR });
    row(LAIR).closed = 'damaged';
    await reconcile();
    expect(links(await load(dm, CITY))[0]).toBe(LAIR);
    expect(playersReceive()).not.toContain(LAIR);
    server.rows = rows().filter((item) => item.id !== LAIR);
    server.writes = [];
    expect(await reconcile()).toBe(0);
    expect(server.writes).toEqual([]);
    expect(links(await load(dm, CITY))[0]).toBe(LAIR);
  });

  it('changes nothing while hidden links are closed to these keys, and looks again later', async () => {
    entry(CITY, 'party', { parentId: LAIR });
    linksRow(id(31), id(7), { parentId: LAIR });
    row(id(31)).closed = 'no-key';
    expect(await reconcile()).toBe(0);
    expect(server.writes).toEqual([]);
    delete row(id(31)).closed;
    expect(await reconcile()).toBe(1);
  });

  it('leaves the newer version of another DM alone', async () => {
    entry(CITY, 'party', { parentId: LAIR });
    // Another DM moves the entry to the top between reading and writing
    server.fail = (write) => {
      if (write !== 'world_secret') return null;
      server.fail = null;
      Object.assign(row(CITY), { revision: 2, payload: { ...row(CITY).payload, parentId: null } });
      return null;
    };
    expect(await reconcile()).toBe(0);
    expect(links(await load(dm, CITY))[0]).toBeNull();
    expect(secretRows()).toEqual([]);
  });

  it('ends with the same entry when two DMs run at once', async () => {
    entry(CITY, 'party', { parentId: LAIR, wikiId: SECRET_ARTICLE });
    await Promise.all([reconcile(), reconcile()]);
    await reconcile();
    expect(links(await load(dm, CITY))).toEqual([LAIR, SECRET_ARTICLE]);
    expect(playersReceive()).not.toContain(LAIR);
    expect(secretRows()).toHaveLength(1);
  });
});
