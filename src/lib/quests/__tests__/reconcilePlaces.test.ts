import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The reconciler with a stubbed store: what it stores again, and what it leaves alone */
const { rows, shops, quests, fails, saved, whereabouts } = vi.hoisted(() => ({
  rows: [] as { id: string; visibility: string; payload: unknown }[],
  shops: [] as unknown[],
  quests: [] as unknown[],
  fails: { shop: false },
  saved: { order: [] as string[], quests: [] as { id: string; payload: { place?: string } }[], content: [] as { kind: string; visibility: string; payload: { worldId?: string | null; audience?: string } }[] },
  whereabouts: { v: 1, parties: {}, characters: {} as Record<string, string> },
}));

vi.mock('../../campaignContent/client', () => ({
  fetchContentOutline: async () => rows.map((row) => ({ id: row.id, kind: 'quest_board' })),
  fetchCampaignContent: async () => rows,
  openCampaignContent: async (_registry: unknown, row: { payload: unknown }) => (row.payload ? { ok: true, value: { kind: 'quest_board', payload: row.payload }, handle: {} } : { ok: false }),
  saveCampaignContent: async (_registry: unknown, input: (typeof saved.content)[number]) => {
    saved.order.push(`board at ${input.payload.worldId === TOWN ? 'town' : 'harbor'}`);
    saved.content.push(input);
  },
  deleteCampaignContent: async () => undefined,
}));
vi.mock('../../campaignContent/library', () => ({ saveWithRetry: (work: () => Promise<unknown>) => work() }));
vi.mock('../../shops', () => ({ loadShops: async () => shops, updateShop: async (_campaign: string, id: string, change: (payload: unknown, secret: { boards?: string[] }) => { secret: { boards?: string[] } }) => {
    if (fails.shop) throw new Error('offline');
    saved.order.push(`shop ${id}: ${(change({}, { boards: ['a'] }).secret.boards ?? []).join()}`);
  } }));
vi.mock('../../shops/kinds', () => ({ SHOP_CONTENT: {} }));
vi.mock('../kinds', () => ({ QUEST_CONTENT: {} }));
vi.mock('../../world', () => ({ buildWorldGraph: () => ({}), descendantIds: () => new Set(), loadWorldNodes: async () => [], loadWhereabouts: async () => ({ whereabouts }) }));
vi.mock('../../wiki/store', () => ({
  fetchWikiRecipients: async () => ({ characters: [{ characterId: ANNA }], memberships: [] }),
  audiencePlan: (key: string) => ({ visibility: key === 'gm' ? 'gm' : 'selected', recipients: [], stale: false }),
}));
vi.mock('../index', () => ({
  loadQuestBook: async () => ({ quests }),
  questShare: () => 'party',
  storedFragments: () => [],
  saveQuest: async (input: (typeof saved.quests)[number]) => void saved.quests.push(input),
}));

import { BoardNotHungError, reconcilePlaces, saveBoardInShop, type OpenBoard } from '../places';

const ANNA = '01a240e4-26d7-79b3-b850-bfdd13a7bc5b';
const TOWN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const HARBOR = '01a240e4-26d7-79b3-b850-bfdd13a7bc2e';
const run = () => reconcilePlaces('campaign', {} as Parameters<typeof reconcilePlaces>[1], {} as Parameters<typeof reconcilePlaces>[2]);
const board = (id: string, change = {}) => ({ id, visibility: 'selected', payload: { v: 1, name: id, worldId: TOWN, show: 'place', audience: `c:${ANNA}`, ...change } });
const quest = (id: string, on: string, place?: string) => ({ id, secret: null, payload: { status: 'offered', board: on, ...(place ? { place } : {}) } });
const shop = (worldId: string | null, visibility = 'gm') => ({ id: 'shop', visibility, payload: { worldId, show: undefined }, secret: { payload: { boards: ['a'] } } });

beforeEach(() => {
  for (const list of [rows, shops, quests, saved.order, saved.quests, saved.content]) list.length = 0;
  whereabouts.characters = { [ANNA]: TOWN };
});

describe('reconcilePlaces', () => {
  it('leaves a quest hidden while its board can’t be read', async () => {
    rows.push(board('a'), { id: 'b', visibility: 'selected', payload: null });
    quests.push(quest('q1', 'a', `c:${ANNA}`), quest('q2', 'b', `c:${ANNA}`), quest('q3', 'gone', `c:${ANNA}`));
    await run();
    // Only the quest whose board was deleted is handed over directly
    expect(saved.quests.map((entry) => [entry.id, entry.payload.place])).toEqual([['q3', undefined]]);
  });

  it('moves a board and its quests with the shop', async () => {
    rows.push(board('a'));
    shops.push(shop(HARBOR));
    quests.push(quest('q1', 'a', `c:${ANNA}`));
    await run();
    expect(saved.content).toMatchObject([{ kind: 'quest_board', visibility: 'gm', payload: { worldId: HARBOR, audience: 'gm' } }]);
    expect(saved.quests).toMatchObject([{ id: 'q1', payload: { place: 'gm' } }]);
  });

  it('names the shop while everyone sees it, and no longer once it is hidden', async () => {
    rows.push(board('a', { show: 'always', audience: undefined }));
    shops.push(shop(TOWN, 'party'));
    await run();
    expect(saved.content).toMatchObject([{ kind: 'quest_board', visibility: 'party', payload: { worldId: TOWN, shopId: 'shop' } }]);
    saved.content.length = rows.length = shops.length = 0;
    rows.push(board('a', { show: 'always', audience: undefined, shopId: 'shop' }));
    shops.push(shop(TOWN));
    await run();
    expect(saved.content).toHaveLength(1);
    expect(saved.content[0].payload).not.toHaveProperty('shopId');
  });

  it('hides a board and its quests when the shop loses its place', async () => {
    rows.push(board('a'));
    shops.push(shop(null));
    quests.push(quest('q1', 'a', `c:${ANNA}`));
    await run();
    expect(saved.content).toMatchObject([{ kind: 'quest_board', visibility: 'gm', payload: { worldId: null } }]);
    expect(saved.quests).toMatchObject([{ id: 'q1', payload: { place: 'gm' } }]);
  });
});

describe('saveBoardInShop', () => {
  type Args = Parameters<typeof saveBoardInShop>;
  const tavern = { ...shop(TOWN), id: 'tavern' } as unknown as NonNullable<Args[2]>;
  const smithy = { ...shop(HARBOR), id: 'smithy', secret: null } as unknown as NonNullable<Args[2]>;
  const save = (worldId: string, target: Args[2], known: Args[3]) =>
    saveBoardInShop('campaign', { v: 1, name: 'Board', worldId, show: 'always' }, target, known, { id: 'a', again: false, previous: { ...board('a'), record: {}, handle: {} } as unknown as OpenBoard }, () => 'gm', {} as Args[6], {} as Args[7], {} as Args[8]);

  it('takes the board out of its old shop before it stores the new place', async () => {
    await save(HARBOR, undefined, [tavern, smithy]);
    expect(saved.order).toEqual(['shop tavern: ', 'board at harbor']);
  });

  it('changes shops in the same order', async () => {
    await save(HARBOR, smithy, [tavern, smithy]);
    expect(saved.order[0]).toBe('shop tavern: ');
    expect(saved.order[1]).toBe('board at harbor');
    expect(saved.order.at(-1)).toBe('shop smithy: a');
  });

  it('leaves the shop alone when nothing changed or the shops are unknown', async () => {
    await save(TOWN, tavern, [tavern, smithy]);
    await save(TOWN, undefined, null);
    expect(saved.order).toEqual(['board at town', 'board at town']);
  });

  it('goes on with the stored board when hanging it up failed', async () => {
    const again = (again: boolean) =>
      saveBoardInShop('campaign', { v: 1, name: 'Board', worldId: HARBOR, show: 'always' }, smithy, [tavern, smithy], { id: 'new', previous: null, again }, () => 'gm', {} as Args[6], {} as Args[7], {} as Args[8]);
    fails.shop = true;
    await expect(again(false)).rejects.toBeInstanceOf(BoardNotHungError);
    fails.shop = false;
    expect(saved.content).toMatchObject([{ id: 'new' }]);
    rows.push(board('new'));
    shops.push(tavern, smithy);
    await expect(again(true)).resolves.toBe('new');
    // The second save changes the stored row instead of adding one
    expect(saved.content[1]).toHaveProperty('previous');
    expect(saved.content[1]).not.toHaveProperty('id');
    expect(saved.order.at(-1)).toMatch(/^shop smithy: .*new$/);
  });

  it('stores a new board under the same id when the first try never arrived', async () => {
    await saveBoardInShop('campaign', { v: 1, name: 'Board', worldId: HARBOR, show: 'always' }, undefined, [], { id: 'new', previous: null, again: true }, () => 'gm', {} as Args[6], {} as Args[7], {} as Args[8]);
    expect(saved.content).toMatchObject([{ id: 'new' }]);
  });
});
