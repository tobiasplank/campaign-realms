/** Which maps the background looks at, and when it asks nothing at all */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FogAccess } from '../../fog/store';
import type { OpenMap } from '../../marksStore';

const world = vi.hoisted(() => ({ boards: [] as object[], revealed: false, asked: [] as string[], saved: [] as string[], broken: [] as string[] }));
vi.mock('../client', () => ({ fetchBoardList: async () => (world.asked.push('list'), world.boards) }));
vi.mock('../store', () => ({
  saveFigures: async (_: unknown, { id }: { id: string }) => {
    if (world.broken.includes(id)) throw new Error('no');
    world.saved.push(id);
  },
}));
vi.mock('../../../campaignContent/unlocks', () => ({ fetchUnlockRecipients: async () => (world.asked.push('people'), { characters: [{ characterId: 'm' }], memberships: [] }) }));
vi.mock('../../../npcs/client', () => ({ fetchNpcs: async () => ({ records: [{ id: 'n', settings: { revealed: world.revealed }, sections: { card: { envelope: { revision: 1 } } } }] }) }));
const { followFigures } = await import('../follow');

const access = { campaignId: 'c' } as FogAccess;
const maps = vi.fn(async () => ['a', 'b'].map((id) => ({ id })) as unknown as OpenMap[]);
const board = (map: string, waiting = false, state = '1') => ({ id: `h${map}`, map, revision: 1, waiting, state });
async function run(anew = true) {
  world.saved = [];
  world.asked = [];
  await followFigures(access, maps, anew);
  return world.saved;
}

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('window', { sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } });
  Object.assign(world, { boards: [board('a'), board('b')], revealed: false, broken: [] });
  maps.mockClear();
});

describe('following figures in the background', () => {
  it('asks once where nothing stands on a map', async () => {
    world.boards = [];
    expect([await run(), world.asked]).toEqual([[], ['list']]);
  });

  it('looks at every map once, and then only at those with something new', async () => {
    expect(await run()).toEqual(['a', 'b']);
    maps.mockClear();
    expect(await run()).toEqual([]);
    expect(maps).not.toHaveBeenCalled();
    world.boards = [board('a', true), board('b')];
    expect(await run()).toEqual(['a']);
    world.boards = [board('a'), board('b', false, '2')];
    expect(await run()).toEqual(['b']);
  });

  it('looks at all of them when players come to know an NPC, and asks for that only when somebody changed', async () => {
    await run();
    world.revealed = true;
    expect([await run(false), world.asked]).toEqual([[], ['list']]);
    expect(await run()).toEqual(['a', 'b']);
  });

  it('comes back to a map that failed, after all others', async () => {
    world.broken = ['a'];
    await expect(run()).rejects.toThrow('figures of maps');
    expect(world.saved).toEqual(['b']);
    world.broken = [];
    expect(await run()).toEqual(['a']);
  });
});
