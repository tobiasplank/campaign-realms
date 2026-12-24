import { describe, expect, it } from 'vitest';
import { hiddenLinkProblems, resolveKeys, worldOrder } from '../tools/importPlan';
import { HIDDEN_LINK_TEXT } from '../tools/world';
import type { WorldNode } from '../../../src/lib/world';

const MILL = '01a27ba8-2671-7c3b-a5cf-6b4bcb4ff664';
const OLD = '01a269df-364a-7aba-9976-9b1be7700cda';

describe('import plan (plan MCP server, focus import)', () => {
  it('replaces keys in id fields, lists and mention tokens', () => {
    const keys = new Map([['mill', MILL]]);
    const { item, unknown } = resolveKeys(
      { title: 'mill', text: `At @[world:mill] near @[world:${OLD}].`, placeId: 'mill', involvedIds: ['mill', OLD], objectives: ['Go to @[world:mill]'], rewardXp: 5 },
      keys,
    );
    expect(item).toEqual({ title: 'mill', text: `At @[world:${MILL}] near @[world:${OLD}].`, placeId: MILL, involvedIds: [MILL, OLD], objectives: [`Go to @[world:${MILL}]`], rewardXp: 5 });
    expect(unknown).toEqual([]);
  });

  it('reports references that are neither keys nor ids', () => {
    expect(resolveKeys({ text: '@[world:tower]', originId: 'hanna' }, new Map()).unknown).toEqual(['tower', 'hanna']);
  });

  it('orders parents before children and finds cycles', () => {
    const order = worldOrder([
      { key: 'tavern', parent: 'village' },
      { key: 'village', parent: 'duchy' },
      { key: 'duchy', parent: null },
      { key: 'smith', parent: OLD },
    ]);
    expect(order).toEqual([2, 1, 0, 3]);
    expect(worldOrder([{ key: 'a', parent: 'b' }, { key: 'b', parent: 'a' }])).toBeNull();
  });
});

describe('links players must not see, before anything is written', () => {
  const stored = (id: string, title: string, visibility: 'gm' | 'party', links: Partial<WorldNode['payload']> = {}, row?: WorldNode['links']): WorldNode => ({
    id,
    visibility,
    updatedAt: '',
    payload: { v: 1, title, type: 'city', parentId: null, summary: '', wikiId: null, ...links },
    stored: { parentId: row ? null : (links.parentId ?? null), wikiId: null },
    ...(row ? { links: row } : {}),
  });
  const world = (items: Record<string, unknown>[]) => items.map(({ key, ...raw }) => ({ key: String(key), raw: { type: 'city', ...raw } }));
  const article = (worldId: string, visibility?: string) => ({ title: 'x', type: 'lore', text: 'x', worldId, ...(visibility ? { visibility } : {}) });
  const problems = (items: Record<string, unknown>[], codex: Record<string, unknown>[] = [], nodes: WorldNode[] = []) =>
    hiddenLinkProblems(world(items), items.map((_item, at) => at), codex, nodes, (id) => nodes.find((node) => node.id === id)?.visibility);

  it('refuses a party node in a gm node of the plan or the register', () => {
    expect(problems([{ key: 'lair', title: 'Lair' }, { key: 'mill', title: 'Mill', parentId: 'lair', visibility: 'party' }])).toEqual([`world[1]: ${HIDDEN_LINK_TEXT}`]);
    expect(problems([{ key: 'mill', title: 'Mill', parentId: OLD, visibility: 'party' }], [], [stored(OLD, 'Lair', 'gm')])).toHaveLength(1);
    expect(problems([{ key: 'duchy', title: 'Duchy', visibility: 'party' }, { key: 'mill', title: 'Mill', parentId: 'duchy', visibility: 'party' }])).toEqual([]);
  });

  it('counts a reused node with the readers it has, not those of the plan', () => {
    const lair = stored(OLD, 'Lair', 'gm');
    expect(problems([{ key: 'lair', title: 'lair', visibility: 'party' }, { key: 'mill', title: 'Mill', parentId: 'lair', visibility: 'party' }], [], [lair])).toHaveLength(1);
    // The mill exists, so nothing of it is written
    expect(problems([{ key: 'mill', title: 'Mill', parentId: OLD, visibility: 'party' }], [], [lair, stored(MILL, 'Mill', 'party')])).toEqual([]);
  });

  it('refuses a gm article, the default, for a party node', () => {
    const items = [{ key: 'mill', title: 'Mill', visibility: 'party' }];
    expect(problems(items, [article('mill')])).toEqual([`codex[0]: ${HIDDEN_LINK_TEXT}`]);
    expect(problems(items, [article('mill', 'party')])).toEqual([]);
    expect(problems([{ key: 'mill', title: 'Mill' }], [article('mill')])).toEqual([]);
  });

  it('links a party article to a node whose hidden place stays as it is', () => {
    const lair = stored(OLD, 'Lair', 'gm');
    const row = { parentId: OLD, wikiId: null } as WorldNode['links'];
    expect(problems([], [article(MILL, 'party')], [lair, stored(MILL, 'Mill', 'party', { parentId: OLD }, row)])).toEqual([]);
    // Stored before links were hidden: the app has to hide it first
    expect(problems([], [article(MILL, 'party')], [lair, stored(MILL, 'Mill', 'party', { parentId: OLD })])).toHaveLength(1);
  });
});
