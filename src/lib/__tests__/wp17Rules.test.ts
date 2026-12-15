import { describe, expect, it } from 'vitest';
import { keepPassages, veilToken } from '../textFragments';
import { factsKey, opponentGroups, opponentsXp, type OpponentFacts } from '../encounters/reward';
import { isCriticalHit, rollAttack } from '../encounters/actions';
import type { PreparedParticipant } from '../encounters/prepared';
import { lineTotal } from '../shops/order';
import { levelHitPoints } from '../rules/srd521/hitPoints';
import { FOOD_SAVE_DC, foodSaveExhaustion } from '../play/sustenance';
import { NICK_DC, REPAIR_MATERIAL_LOST_BY, toolCheckBonus, toolOutcome } from '../rules/srd521/repair';
import { exhaustedSpeed, exhaustionPenalty, rollAdjustment } from '../play/conditions';
import { packWeight } from '../play/packs';
import { carriedWeight } from '../items/load';
import { ref, srd } from '../rules/srd521/__tests__/fixtures';
import type { Rng } from '../play/dice';

const VEIL = '01a25000-0000-7000-8000-00000000000a';

describe('keepPassages', () => {
  it('puts back veil tokens a player removed and keeps their hints', () => {
    const previous = { text: `Before ${veilToken(VEIL)} after`, veils: { [VEIL]: 'A secret' } };
    const edited = keepPassages({ text: 'Rewritten', title: 'Day 3' }, previous);
    expect(edited).toEqual({ text: `Rewritten\n\n${veilToken(VEIL)}`, title: 'Day 3', veils: { [VEIL]: 'A secret' } });
    // Nothing removed: the text stays as written
    expect(keepPassages({ text: previous.text }, previous).text).toBe(previous.text);
  });
});

describe('opponent XP', () => {
  const participant = (key: string, side: PreparedParticipant['side'], source: PreparedParticipant['source'], ref: string, count: number, xp?: number): PreparedParticipant => ({
    key,
    side,
    source,
    ref,
    count,
    ...(xp !== undefined ? { xp } : {}),
  });
  const facts = new Map<string, OpponentFacts>([['srd:goblin-warrior', { xp: 50, challengeRating: 0.25, creatureType: 'humanoid', gear: [] }]]);

  it('sums the stat block XP of the other side, overrides first', () => {
    const list = [participant('a', 'enemies', 'srd', 'goblin-warrior', 3), participant('b', 'enemies', 'npc', 'x', 1, 200), participant('c', 'players', 'pc', 'y', 1)];
    expect(opponentGroups(list).map((item) => item.key)).toEqual(['a', 'b']);
    expect(factsKey(list[0])).toBe('srd:goblin-warrior');
    expect(factsKey(list[1])).toBeNull();
    expect(opponentsXp(list, facts)).toBe(350);
  });
});

describe('attack rolls', () => {
  // A fixed sequence of dice, so results are deterministic
  const dice = (...values: number[]): Rng => {
    let index = 0;
    return () => values[index++ % values.length];
  };
  const option = { name: 'Scimitar', toHit: 4, damage: '1d6+2' } as const;

  it('doubles the damage dice on a natural 20 only', () => {
    expect(isCriticalHit(20)).toBe(true);
    expect(isCriticalHit(19)).toBe(false);
    const critical = rollAttack('a', 'b', option, 'normal', {}, dice(20, 3, 5));
    expect(critical.dice).toEqual([20]);
    expect(critical.damage).toEqual({ formula: '1d6+2', dice: [3, 5], mod: 2 });
    const hit = rollAttack('a', 'b', option, 'normal', {}, dice(12, 4));
    expect(hit.damage).toEqual({ formula: '1d6+2', dice: [4], mod: 2 });
  });
});

describe('rules numbers', () => {
  it('prices lines, hit points per level and the food save', () => {
    expect(lineTotal({ price: 250, quantity: 3 })).toBe(750);
    expect(levelHitPoints(8, 'fixed', 2)).toBe(7);
    expect(levelHitPoints(8, 1, -3)).toBe(1);
    expect(levelHitPoints(10, 6, 1)).toBe(7);
    expect(FOOD_SAVE_DC).toBe(10);
    expect(foodSaveExhaustion(9)).toBe(1);
    expect(foodSaveExhaustion(10)).toBe(0);
  });

  it('decides tool repairs with the shared constants', () => {
    expect(NICK_DC).toBe(8);
    expect(toolCheckBonus(2, true, 3)).toBe(5);
    expect(toolCheckBonus(2, false, 3)).toBe(2);
    expect(toolOutcome(12 - REPAIR_MATERIAL_LOST_BY, 12)).toEqual({ success: false, materialLost: true });
    expect(toolOutcome(12 - REPAIR_MATERIAL_LOST_BY + 1, 12)).toEqual({ success: false, materialLost: false });
  });

  it('applies Exhaustion to D20 Tests and Speed', () => {
    expect(exhaustionPenalty(3)).toBe(6);
    expect(exhaustedSpeed(30, 2)).toBe(20);
    expect(exhaustedSpeed(10, 3)).toBe(0);
    expect(rollAdjustment([], 2, 'save').modifier).toBe(-4);
  });

  it('weighs packs as the carried weight does', () => {
    const itemOf = (item: string) => srd.get('item', item);
    const pack = { items: [{ ref: ref('item', 'rope'), quantity: 2 }, { ref: ref('item', 'waterskin'), quantity: 1 }] };
    expect(packWeight(pack, itemOf)).toBe(carriedWeight(pack.items, itemOf, 0, undefined));
    // A drunk waterskin weighs less than a full one
    expect(packWeight(pack, itemOf, { [ref('item', 'waterskin')]: 0 })).toBeLessThan(packWeight(pack, itemOf));
  });
});
