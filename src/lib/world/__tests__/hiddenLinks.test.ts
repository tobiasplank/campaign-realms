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
        .map((row) => ({ ...row, envelope: { keyVersion: 1, revision: row.revision } }))
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    openCampaignContent: async (kinds: Record<string, (value: unknown) => { ok: boolean; value?: unknown }>, row: Row) => {
      if (row.closed) return { ok: false, reason: row.closed };
      const parsed = kinds[row.kind](row.payload);
      return parsed.ok ? { ok: true, value: { kind: row.kind, payload: parsed.value }, handle: { id: row.id, revision: row.revision, visibility: row.visibility } } : { ok: false, reason: 'damaged' };
    },
    saveCampaignContent: async (_kinds: unknown, input: { kind: string; visibility: string; payload: Record<string, unknown>; id?: string; previous?: { id: string; revision: number } }, _keys: unknown, who: { turn?: () => Promise<void> }) => {
      await who.turn?.();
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
import { deleteWorldNode, HiddenLinksError, importWorldNodes, loadWorldNodes, loadWorldSecrets, saveWorldNode, type WorldNode, type WorldNodeInput } from '..';
import { linksRowId } from '../links';
import { reconcileWorldLinks } from '../reconcileLinks';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CITY, LAIR, KINGDOM, ARTICLE, SECRET_ARTICLE] = [1, 2, 3, 4, 5].map(id);
const me = {} as Identity;
const dmWith = (seed: number) => ({ keys: { dm: { key: new Uint8Array(32).fill(seed), version: seed } } }) as unknown as CampaignKeys;
const dm = dmWith(1);
const rowIdOf = (worldId: string, keys = dm) => linksRowId('c', worldId, keys.keys.dm!.key);
const player = { keys: {} } as unknown as CampaignKeys;

const put = (row: Partial<Row> & Pick<Row, 'id' | 'kind' | 'visibility'>, payload: Record<string, unknown> = {}) => {
  server.rows.push({ revision: 1, updatedAt: String(++server.clock).padStart(6, '0'), payload, ...row });
};
const entry = (nodeId: string, visibility: string, more: Record<string, unknown> = {}) =>
  put({ id: nodeId, kind: 'world', visibility }, { v: 1, title: `Entry ${nodeId.slice(-1)}`, type: 'city', parentId: null, summary: '', wikiId: null, ...more });
const linksRow = async (worldId: string, links: { parentId?: string; wikiId?: string }) => put({ id: await rowIdOf(worldId), kind: 'world_secret', visibility: 'gm' }, { v: 1, worldId, ...links });
const row = (rowId: string) => rows().find((item) => item.id === rowId)!;
const openTo = (rowId: string, visibility: string) => {
  row(rowId).visibility = visibility;
};
const secretRows = () => rows().filter((item) => item.kind === 'world_secret');
/** What the row of an entry hides; undefined without a row */
const held = (worldId: string) => {
  const found = secretRows().filter((item) => item.payload.worldId === worldId && !('npcId' in item.payload));
  expect(found.length).toBeLessThan(2);
  return found[0] && [found[0].payload.parentId, found[0].payload.wikiId];
};
const links = (node: WorldNode | undefined) => [node?.payload.parentId, node?.payload.wikiId];
const load = async (keys: CampaignKeys, nodeId: string) => {
  server.dm = keys === dm;
  const node = (await loadWorldNodes('c', keys, me)).find((item) => item.id === nodeId);
  server.dm = true;
  return node;
};
const change = (node: WorldNode | null, input: Partial<WorldNodeInput>) =>
  saveWorldNode({ campaignId: 'c', title: 'Reedport', type: 'city', parentId: null, visibility: 'party', ...node?.payload, ...input } as WorldNodeInput, node, dm, me);
const reconcile = async () => (await reconcileWorldLinks('c', dm, me)).stored;
/** Everything players' browsers receive */
const playersReceive = () => JSON.stringify(rows().filter((item) => item.visibility !== 'gm').map((item) => item.payload));

/** Nothing remembered of earlier runs */
const newTab = () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) });
};

beforeEach(() => {
  Object.assign(server, { rows: [], writes: [], clock: 0, dm: true, fail: null });
  newTab();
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
    expect(server.writes).toEqual(['world', 'world_secret']);
    expect(held(node)).toEqual([undefined, undefined]);
    expect(links(await load(player, node))[0]).toBe(KINGDOM);
    server.writes = [];
    await change((await load(dm, node))!, { parentId: LAIR });
    expect(server.writes).toEqual(['world_secret', 'world']);
    expect(playersReceive()).not.toContain(LAIR);
  });

  it('forgets a hidden link the DM removes', async () => {
    const node = await change(null, { parentId: LAIR });
    await change((await load(dm, node))!, { parentId: null });
    expect(held(node)).toEqual([undefined, undefined]);
    expect(links(await load(dm, node))[0]).toBeNull();
  });

  it('keeps hidden links over a save that changes something else', async () => {
    const node = await change(null, { parentId: LAIR, wikiId: SECRET_ARTICLE });
    await change((await load(dm, node))!, { title: 'Reedport the Old' });
    expect(links(await load(dm, node))).toEqual([LAIR, SECRET_ARTICLE]);
    expect(row(await rowIdOf(node)).revision).toBe(1);
  });

  it('keeps the picture and the organizations of an entry over saves that know nothing of them', async () => {
    const image = { path: `${id(30)}/${id(31)}.bin`, key: `${'A'.repeat(43)}=`, width: 800, height: 600 };
    entry(CITY, 'party', { image, memberOf: [id(32)] });
    const form = { campaignId: 'c', title: 'Reedport', type: 'city', parentId: LAIR, summary: 'Rebuilt', wikiId: null, visibility: 'party' } as const;
    await saveWorldNode({ ...form, ai: false }, (await load(dm, CITY))!, dm, me);
    expect((await load(dm, CITY))?.payload).toMatchObject({ summary: 'Rebuilt', parentId: LAIR, image, memberOf: [id(32)] });
    // The automat stores the entry anew when a place above it is hidden
    await saveWorldNode({ ...form, parentId: KINGDOM }, (await load(dm, CITY))!, dm, me);
    row(KINGDOM).visibility = 'gm';
    expect(await reconcile()).toBe(1);
    expect((await load(dm, CITY))?.payload).toMatchObject({ image, memberOf: [id(32)] });
  });

  it('never touches an entry of a newer version it cannot read', async () => {
    entry(CITY, 'party', { parentId: LAIR, later: true });
    expect(await load(dm, CITY)).toBeUndefined();
    expect(await reconcile()).toBe(0);
    expect(row(CITY).payload).toMatchObject({ parentId: LAIR, later: true });
  });

  it('takes the hidden links back when the entry was changed by another DM', async () => {
    entry(CITY, 'party', { parentId: KINGDOM });
    const stale = (await load(dm, CITY))!;
    await change((await load(dm, CITY))!, { parentId: null });
    await expect(change(stale, { parentId: LAIR })).rejects.toMatchObject({ status: 409 });
    expect(held(CITY)).toEqual([undefined, undefined]);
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
    expect(held(CITY)).toEqual([LAIR, undefined]);
  });

  it('counts as saved when only the clearing afterwards fails', async () => {
    const node = await change(null, { parentId: LAIR });
    server.fail = (write) => (write === 'world_secret' ? new RequestError(403) : null);
    await change((await load(dm, node))!, { parentId: KINGDOM });
    expect(links(await load(dm, node))[0]).toBe(KINGDOM);
    server.fail = null;
    expect(held(node)).toEqual([LAIR, undefined]);
    await reconcile();
    expect(held(node)).toEqual([undefined, undefined]);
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

describe('the row of an entry', () => {
  const rowsOf = (worldId: string) => secretRows().filter((item) => item.payload.worldId === worldId);

  it('is found after a change of the DM key and never gets a second one', async () => {
    const node = await change(null, { parentId: LAIR });
    const later = dmWith(2);
    const stored = (await loadWorldNodes('c', later, me)).find((item) => item.id === node)!;
    expect(stored.payload.parentId).toBe(LAIR);
    await saveWorldNode({ campaignId: 'c', visibility: 'party', ...stored.payload, wikiId: SECRET_ARTICLE }, stored, later, me);
    expect(rowsOf(node).map((item) => item.id)).toEqual([await rowIdOf(node)]);
    expect(held(node)).toEqual([LAIR, SECRET_ARTICLE]);
  });

  it('is written over when nobody can read it, and left alone when only these keys do not open it', async () => {
    entry(CITY, 'party', { parentId: LAIR });
    await linksRow(CITY, {});
    const rowId = await rowIdOf(CITY);
    row(rowId).closed = 'no-key';
    await expect(change((await load(dm, CITY))!, {})).rejects.toMatchObject({ status: 409 });
    expect(row(rowId).revision).toBe(1);
    row(rowId).closed = 'damaged';
    await change((await load(dm, CITY))!, {});
    expect(row(rowId)).toMatchObject({ revision: 2, payload: { worldId: CITY, parentId: LAIR } });
    expect(playersReceive()).not.toContain(LAIR);
    expect(links(await load(dm, CITY))[0]).toBe(LAIR);
  });

  it('becomes one again when two exist, and all go with the entry', async () => {
    entry(CITY, 'party');
    put({ id: await rowIdOf(CITY, dmWith(2)), kind: 'world_secret', visibility: 'gm' }, { v: 1, worldId: CITY, parentId: LAIR });
    put({ id: await rowIdOf(CITY), kind: 'world_secret', visibility: 'gm' }, { v: 1, worldId: CITY, wikiId: SECRET_ARTICLE });
    expect(links(await load(dm, CITY))).toEqual([LAIR, SECRET_ARTICLE]);
    expect(await reconcile()).toBe(1);
    expect(links(await load(dm, CITY))).toEqual([LAIR, SECRET_ARTICLE]);
    const [counts, other] = rowsOf(CITY).sort((a, b) => (a.id < b.id ? -1 : 1));
    expect([counts.payload, other.payload]).toEqual([{ v: 1, worldId: CITY, parentId: LAIR, wikiId: SECRET_ARTICLE }, { v: 1, worldId: CITY }]);
    expect(await reconcile()).toBe(0);
    await change((await load(dm, CITY))!, { parentId: null });
    expect(links(await load(dm, CITY))).toEqual([null, SECRET_ARTICLE]);
    await deleteWorldNode('c', (await load(dm, CITY))!);
    expect(secretRows()).toEqual([]);
  });
});

describe('a writer who may not touch the row (the assistant)', () => {
  const save = (node: WorldNode | null, input: Partial<WorldNodeInput>) =>
    saveWorldNode({ campaignId: 'c', title: 'Reedport', type: 'city', parentId: null, visibility: 'party', ...node?.payload, ...input } as WorldNodeInput, node, dm, me, { rowLocked: true });

  it('is refused before anything is written', async () => {
    await expect(save(null, { parentId: LAIR })).rejects.toThrow(HiddenLinksError);
    await expect(save(null, { wikiId: SECRET_ARTICLE })).rejects.toThrow(HiddenLinksError);
    const node = await change(null, { parentId: LAIR });
    server.writes = [];
    await expect(save((await load(dm, node))!, { parentId: KINGDOM })).rejects.toThrow(HiddenLinksError);
    await expect(save((await load(dm, node))!, { parentId: null })).rejects.toThrow(HiddenLinksError);
    expect(server.writes).toEqual([]);
  });

  it('may rename an entry with hidden links, which keep their row', async () => {
    const node = await change(null, { parentId: LAIR });
    server.writes = [];
    await save((await load(dm, node))!, { title: 'Reedport the Old' });
    expect(server.writes).toEqual(['world']);
    expect(links(await load(dm, node))[0]).toBe(LAIR);
    expect(playersReceive()).not.toContain(LAIR);
  });

  it('may create what hides nothing', async () => {
    await save(null, { parentId: KINGDOM, wikiId: ARTICLE });
    await save(null, { parentId: LAIR, visibility: 'gm' });
    expect(secretRows()).toEqual([]);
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
    expect(held(CITY)).toEqual([undefined, undefined]);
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
    await linksRow(id(7), { parentId: LAIR });
    const closed = await rowIdOf(id(7));
    row(closed).closed = 'no-key';
    expect(await reconcile()).toBe(0);
    expect(server.writes).toEqual([]);
    delete row(closed).closed;
    expect(await reconcile()).toBe(1);
  });

  it('names the entries it could not store, and goes on with the others', async () => {
    entry(CITY, 'party', { parentId: LAIR });
    entry(id(7), 'party', { wikiId: SECRET_ARTICLE });
    const taken = await rowIdOf(CITY);
    // Its id is taken by a row that is none of ours
    put({ id: taken, kind: 'journal', visibility: 'party' });
    expect(await reconcileWorldLinks('c', dm, me)).toEqual({ stored: 1, failed: ['Entry 1'] });
    expect(playersReceive()).not.toContain(SECRET_ARTICLE);
    server.rows = rows().filter((item) => item.id !== taken);
    expect(await reconcileWorldLinks('c', dm, me)).toEqual({ stored: 1, failed: [] });
    expect(playersReceive()).not.toContain(LAIR);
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
    expect(held(CITY)).toEqual([undefined, undefined]);
  });

  it('forgets what it knew once anything changed, and looks again after ten minutes', async () => {
    entry(CITY, 'party', { parentId: KINGDOM });
    await reconcile();
    // Hidden and opened up again before a run found everything in order
    openTo(KINGDOM, 'gm');
    expect(await reconcile()).toBe(1);
    openTo(KINGDOM, 'party');
    expect(await reconcile()).toBe(1);
    expect(await reconcile()).toBe(0);
    // What another browser left behind
    Object.assign(row(CITY).payload, { parentId: LAIR });
    expect(await reconcile()).toBe(0);
    vi.useFakeTimers({ now: Date.now() + 601_000, toFake: ['Date'] });
    expect(await reconcile()).toBe(1);
    vi.useRealTimers();
  });

  it('looks again while an entry could not be opened', async () => {
    entry(CITY, 'party', { parentId: LAIR });
    row(CITY).closed = 'no-key';
    expect(await reconcile()).toBe(0);
    delete row(CITY).closed;
    expect(await reconcile()).toBe(1);
    expect(playersReceive()).not.toContain(LAIR);
  });
});

/**
 * Two browsers at once: every write waits for its turn, and every order of
 * the turns is played through. The first turn of a browser is its loading.
 */
describe('two DMs at once', () => {
  interface Browser {
    who: Identity;
    /** Lets the browser do its next step and waits until it stands before another one; false once it is done */
    step: () => Promise<boolean>;
  }

  function browser(work: (who: Identity) => Promise<unknown>): Browser {
    let go: () => void = () => undefined;
    let arrived: (waiting: boolean) => void = () => undefined;
    let done = false;
    const turn = () =>
      new Promise<void>((resolve) => {
        go = resolve;
        arrived(true);
      });
    const who = { turn } as unknown as Identity;
    void turn()
      .then(() => work(who))
      .catch(() => undefined)
      .then(() => {
        done = true;
        arrived(false);
      });
    return {
      who,
      step: () => {
        if (done) return Promise.resolve(false);
        const next = new Promise<boolean>((resolve) => {
          arrived = resolve;
        });
        go();
        return next;
      },
    };
  }

  /** Plays every order of the turns of two browsers; `check` gets the order for its message */
  async function everyOrder(start: () => void, works: ((who: Identity) => Promise<unknown>)[], check: (order: string) => Promise<void>) {
    const played = new Set<string>();
    const open: string[] = [''];
    while (open.length > 0) {
      const prefix = open.pop()!;
      Object.assign(server, { rows: [], writes: [] });
      newTab();
      start();
      const browsers = works.map(browser);
      const running = works.map(() => true);
      let order = '';
      while (running.some(Boolean)) {
        const planned = order.length < prefix.length ? Number(prefix[order.length]) : running.indexOf(true);
        if (order.length >= prefix.length && running.every(Boolean)) open.push(`${order}1`);
        order += planned;
        running[planned] = await browsers[planned].step();
      }
      if (played.has(order)) continue;
      played.add(order);
      await check(order);
    }
    return played.size;
  }

  const hidden = () => {
    entry(LAIR, 'gm');
    entry(KINGDOM, 'party');
    put({ id: SECRET_ARTICLE, kind: 'wiki', visibility: 'gm' });
    entry(CITY, 'party', { parentId: LAIR, wikiId: SECRET_ARTICLE });
  };
  const run = (who: Identity) => reconcileWorldLinks('c', dm, who);
  const twice = async (who: Identity) => {
    await run(who);
    await run(who);
  };
  const settle = async () => {
    await reconcile();
    await reconcile();
  };
  const edit = (input: Partial<WorldNodeInput>, saved: { ok: boolean }) => async (who: Identity) => {
    saved.ok = false;
    const node = (await loadWorldNodes('c', dm, me)).find((item) => item.id === CITY)!;
    await saveWorldNode({ campaignId: 'c', visibility: 'party', ...node.payload, ...input }, node, dm, who);
    saved.ok = true;
  };

  it('never lose a link while both hide it', async () => {
    const orders = await everyOrder(hidden, [twice, twice], async (order) => {
      expect(links(await load(dm, CITY)), order).toEqual([LAIR, SECRET_ARTICLE]);
      await settle();
      expect(links(await load(dm, CITY)), order).toEqual([LAIR, SECRET_ARTICLE]);
      expect(playersReceive(), order).not.toContain(LAIR);
      expect(playersReceive(), order).not.toContain(SECRET_ARTICLE);
    });
    expect(orders).toBeGreaterThan(10);
  });

  it('never lose a link when the DM key changes in between, though two rows may come about', async () => {
    // One run each: with two the orders are too many to play
    const with2 = (who: Identity) => reconcileWorldLinks('c', dmWith(2), who);
    let two = 0;
    await everyOrder(hidden, [run, with2], async (order) => {
      if (secretRows().length > 1) two++;
      expect(links(await load(dm, CITY)), order).toEqual([LAIR, SECRET_ARTICLE]);
      await settle();
      expect(links(await load(dm, CITY)), order).toEqual([LAIR, SECRET_ARTICLE]);
      expect(playersReceive(), order).not.toContain(LAIR);
      expect(playersReceive(), order).not.toContain(SECRET_ARTICLE);
      expect(secretRows().filter((item) => item.payload.parentId || item.payload.wikiId), order).toHaveLength(1);
    });
    expect(two).toBeGreaterThan(0);
  });

  it('follow the one who edits the entry, also with another version of the DM key', async () => {
    const other = dmWith(2);
    for (const parentId of [null, KINGDOM]) {
      let ok = false;
      const editing = async (who: Identity) => {
        ok = false;
        const node = (await loadWorldNodes('c', other, me)).find((item) => item.id === CITY)!;
        await saveWorldNode({ campaignId: 'c', visibility: 'party', ...node.payload, parentId }, node, other, who);
        ok = true;
      };
      await everyOrder(hidden, [run, editing], async (order) => {
        await settle();
        expect(links(await load(dm, CITY)), `${parentId} ${order} ${ok}`).toEqual([ok ? parentId : LAIR, SECRET_ARTICLE]);
        expect(playersReceive(), order).not.toContain(LAIR);
      });
    }
  });

  it('never lose a link while both open it up again', async () => {
    const opened = async () => {
      hidden();
      row(LAIR).visibility = 'party';
      row(CITY).payload = { ...row(CITY).payload, parentId: null, wikiId: null };
    };
    const rowId = await rowIdOf(CITY);
    await everyOrder(
      () => {
        void opened();
        put({ id: rowId, kind: 'world_secret', visibility: 'gm' }, { v: 1, worldId: CITY, parentId: LAIR, wikiId: SECRET_ARTICLE });
      },
      [twice, twice],
      async (order) => {
        await settle();
        expect(links(await load(dm, CITY)), order).toEqual([LAIR, SECRET_ARTICLE]);
        expect(links(await load(player, CITY)), order).toEqual([LAIR, null]);
        expect(held(CITY), order).toEqual([undefined, SECRET_ARTICLE]);
      },
    );
  });

  it('follow the one who edits the entry, and lose nothing when that one is refused', async () => {
    for (const input of [{ parentId: null }, { parentId: KINGDOM }, { title: 'Reedport the Old' }]) {
      const saved = { ok: false };
      await everyOrder(hidden, [twice, edit(input, saved)], async (order) => {
        await settle();
        const parent = saved.ok && 'parentId' in input ? input.parentId : LAIR;
        expect(links(await load(dm, CITY)), `${JSON.stringify(input)} ${order} ${saved.ok}`).toEqual([parent, SECRET_ARTICLE]);
        expect(playersReceive(), order).not.toContain(LAIR);
      });
    }
  });
});
