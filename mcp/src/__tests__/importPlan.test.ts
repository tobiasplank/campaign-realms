import { describe, expect, it } from 'vitest';
import { resolveKeys, worldOrder } from '../tools/importPlan';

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
