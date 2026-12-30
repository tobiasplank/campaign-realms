import { describe, expect, it } from 'vitest';
import { computeReward, plannedLoot } from '../fightReward';
import type { OpponentFacts } from '../reward';
import { parseRewardPlan } from '../events';
import { rewardPlan } from '../launch';
import type { PreparedParticipant } from '../prepared';

const goblin: OpponentFacts = { xp: 50, creatureType: 'humanoid', gear: [{ ref: 'srd:item:scimitar', quantity: 1 }, { ref: 'srd:item:leather-armor', quantity: 1 }] };
const facts = (source: string) => (source === 'srd:goblin-warrior' ? goblin : null);
const stages = [{ id: 'good', value: 100, armor: 0 }, { id: 'worn', value: 50, armor: 10 }] as never;
const base = { facts, stages: [], isArmor: () => false, pool: [], random: () => 0.5 };

describe('reward of a fight', () => {
  it('takes the gear of the defeated and the XP of their stat blocks', () => {
    const reward = computeReward({ ...base, defeated: [{ pid: 'a', source: 'srd:goblin-warrior' }, { pid: 'b', source: 'srd:goblin-warrior' }], plan: { mode: 'manual', groups: [] } });
    expect(reward).toEqual({ xp: 100, items: [{ ref: 'srd:item:scimitar', quantity: 2 }, { ref: 'srd:item:leather-armor', quantity: 2 }], coins: {} });
  });

  it('uses planned loot, XP, extras and stages', () => {
    const reward = computeReward({
      ...base,
      stages,
      defeated: [{ pid: 'a', source: 'srd:goblin-warrior' }, { pid: 'n', source: null }],
      plan: { mode: 'semi', groups: [{ pids: ['a'], loot: [{ ref: 'srd:item:dagger', quantity: 2, condition: 'worn' }], xp: 70 }, { pids: ['n'], xp: 200 }], items: [{ ref: 'srd:item:rope', quantity: 1 }], coins: { gp: 5 } },
    });
    expect(reward).toEqual({ xp: 270, items: [{ ref: 'srd:item:dagger', quantity: 2, condition: 'worn' }, { ref: 'srd:item:rope', quantity: 1 }], coins: { gp: 5 } });
  });

  it('adds the generator in automatic mode and keeps a planned total', () => {
    const reward = computeReward({ ...base, defeated: [{ pid: 'a', source: 'srd:goblin-warrior' }], plan: { mode: 'auto', groups: [{ pids: ['a'], loot: [] }], xp: 999 } });
    expect(reward.xp).toBe(999);
    expect(reward.items).toEqual([]);
    expect(Object.values(reward.coins).reduce((sum, amount) => sum + amount, 0)).toBeGreaterThan(0);
    // random 0.5 is above the trinket chance
    expect(reward.trinket).toBeUndefined();
  });

  it('finds a trinket in one of four automatic fights, never in other modes', () => {
    const low = { ...base, random: () => 0.1 };
    const auto = computeReward({ ...low, defeated: [{ pid: 'a', source: 'srd:goblin-warrior' }], plan: { mode: 'auto', groups: [] } });
    expect(auto.trinket).toBe(11);
    expect(computeReward({ ...low, defeated: [{ pid: 'a', source: 'srd:goblin-warrior' }], plan: { mode: 'semi', groups: [] } }).trinket).toBeUndefined();
  });

  it('tells what was planned for the NPCs and beside them, not the gear of others', () => {
    const [dagger, rope] = [{ ref: 'srd:item:dagger', quantity: 1 }, { ref: 'srd:item:rope', quantity: 1 }];
    const plan = { mode: 'manual' as const, groups: [{ pids: ['a'], loot: [{ ref: 'srd:item:club', quantity: 1 }] }, { pids: ['n', 'm'], loot: [{ ...dagger, condition: 'worn' }] }], items: [rope], coins: { gp: 5 } };
    expect(plannedLoot(plan, new Set(['n']))).toEqual({ items: [dagger, rope], coins: { gp: 5 } });
    expect(plannedLoot(null, new Set(['n']))).toEqual({ items: [], coins: {} });
  });

  it('builds a plan the event parser accepts', () => {
    const goblins: PreparedParticipant = { key: 'g', source: 'srd', ref: 'goblin-warrior', count: 2, side: 'enemies', loot: [{ ref: 'srd:item:dagger', quantity: 1 }], xp: 60 };
    const plan = rewardPlan({ participants: [goblins], lootMode: 'semi', loot: { coins: { sp: 30 } } }, [{ key: 'g', pids: ['p1', 'p2'] }]);
    expect(plan).toEqual({ mode: 'semi', groups: [{ pids: ['p1', 'p2'], loot: [{ ref: 'srd:item:dagger', quantity: 1 }], xp: 60 }], coins: { sp: 30 } });
    expect(parseRewardPlan({ t: 'reward', ...plan })).toEqual(plan);
    expect(parseRewardPlan({ t: 'reward', ...plan, mode: 'x' })).toBeNull();
  });

  it('wears monster gear by its use in the fight', () => {
    const record = (over: Record<string, unknown>) => ({ seq: 1, pid: 'a', target: 'p', name: 'Scimitar', natural: 10, total: 14, critical: false, damage: 5, outcome: 'hit', applied: 5, kind: 'attack', ...over }) as never;
    const attacks = [record({}), record({ natural: 1, outcome: 'miss', applied: 0 }), record({ pid: 'p', target: 'a', name: 'Longsword', critical: true })];
    const reward = computeReward({
      ...base,
      stages,
      isArmor: (ref: string) => ref === 'srd:item:leather-armor',
      defeated: [{ pid: 'a', source: 'srd:goblin-warrior' }],
      plan: { mode: 'manual', groups: [{ pids: ['a'], loot: [{ ref: 'srd:item:scimitar', quantity: 1, condition: 'good' }, { ref: 'srd:item:leather-armor', quantity: 1, condition: 'good' }] }] },
      // Scimitar: 1 + 3 points, durability 4; armor: one critical hit, 3 points, durability 5
      wear: { attacks, durability: (ref: string) => (ref === 'srd:item:scimitar' ? 4 : 5), weaponName: (ref: string) => (ref === 'srd:item:scimitar' ? 'Scimitar' : null) },
    });
    expect(reward.items).toEqual([{ ref: 'srd:item:scimitar', quantity: 1, condition: 'worn' }, { ref: 'srd:item:leather-armor', quantity: 1, condition: 'good' }]);
  });
});
