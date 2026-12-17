import { describe, expect, it } from 'vitest';
import { baseValueCp, coinsFor, generateLoot, itemValueCp, pickItems, typeFactor, type PoolItem } from '../lootGenerator';
import { difficultyOf, partyBudget, statBlockXp } from '../difficulty';

const goblin = { xp: 50, creatureType: 'humanoid' };
const wolf = { xp: 50, creatureType: 'beast' };
const pool: PoolItem[] = [
  { ref: 'srd:item:healers-kit', cost: 500, consumable: false },
  { ref: 'srd:item:potion-of-healing', cost: 5000, consumable: true },
  { ref: 'srd:item:torch', cost: 1, consumable: true },
  { ref: 'campaign:0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b@3', rarity: 'uncommon', consumable: false },
];
const sum = (coins: Record<string, number | undefined>) => (coins.cp ?? 0) + (coins.sp ?? 0) * 10 + (coins.ep ?? 0) * 50 + (coins.gp ?? 0) * 100 + (coins.pp ?? 0) * 1000;

describe('loot generator', () => {
  it('values a fight by XP and creature type', () => {
    // 4 goblins: 4 x 50 x 1.5 x 0.1 = 30 GP
    expect(baseValueCp([goblin, goblin, goblin, goblin])).toBe(3000);
    expect(baseValueCp([wolf, wolf])).toBe(0);
    expect(typeFactor(null)).toBe(1);
    expect(typeFactor('dragon')).toBe(2);
  });

  it('pays small sums in silver and copper, large ones in gold and platinum', () => {
    const low = coinsFor(1234);
    expect(sum(low)).toBe(1234);
    expect(low.gp).toBeUndefined();
    const middle = coinsFor(23_456);
    expect(sum(middle)).toBe(23_456);
    expect(middle.gp).toBeGreaterThan(0);
    expect(middle.pp).toBeUndefined();
    const high = coinsFor(1_234_567);
    expect(sum(high)).toBe(1_234_567);
    expect(high.pp).toBeGreaterThan(0);
  });

  it('prices magic items by rarity, consumables at half', () => {
    expect(itemValueCp({ ref: 'x', rarity: 'uncommon', consumable: false })).toBe(40000);
    expect(itemValueCp({ ref: 'x', rarity: 'uncommon', consumable: true })).toBe(20000);
    expect(itemValueCp({ ref: 'x', consumable: false })).toBeNull();
    expect(itemValueCp({ ref: 'x', rarity: 'rare', cost: 1_500_000, consumable: true })).toBe(1_500_000);
    expect(itemValueCp({ ref: 'x', rarity: 'artifact', cost: 100, consumable: false })).toBeNull();
  });

  it('buys a magic item only when the share reaches its value', () => {
    expect(pickItems(30000, pool, () => 0).items.some((line) => line.ref.startsWith('campaign:'))).toBe(false);
    const rich = pickItems(50000, pool, () => 0);
    expect(rich.items[0].ref.startsWith('campaign:')).toBe(true);
    expect(rich.spentCp).toBeLessThanOrEqual(50000);
  });

  it('keeps the whole value in coins and items, within the spread', () => {
    for (const roll of [0, 0.3, 0.99]) {
      let calls = 0;
      const random = () => (calls++ === 0 ? roll : 0.5);
      const loot = generateLoot([goblin, goblin, goblin, goblin], pool, random);
      expect(loot.valueCp).toBeGreaterThanOrEqual(1500);
      expect(loot.valueCp).toBeLessThanOrEqual(4500);
      const itemValue = loot.items.reduce((total, line) => total + (itemValueCp(pool.find((item) => item.ref === line.ref)!) ?? 0) * line.quantity, 0);
      expect(sum(loot.coins) + itemValue).toBe(loot.valueCp);
    }
    expect(generateLoot([wolf], pool)).toEqual({ coins: {}, items: [], valueCp: 0 });
  });
});

describe('difficulty', () => {
  it('sums the budget per character and rates the XP', () => {
    const budget = partyBudget([1, 1, 1, 1]);
    expect(budget).toEqual({ low: 200, moderate: 300, high: 400 });
    expect(difficultyOf(50, budget)).toBe('trivial');
    expect(difficultyOf(200, budget)).toBe('low');
    expect(difficultyOf(300, budget)).toBe('moderate');
    expect(difficultyOf(400, budget)).toBe('high');
    expect(difficultyOf(401, budget)).toBe('deadly');
    expect(difficultyOf(100, partyBudget([]))).toBeNull();
    expect(partyBudget([25]).high).toBe(22000);
  });

  it('falls back to the XP of the challenge rating', () => {
    expect(statBlockXp({ xp: 450 })).toBe(450);
    expect(statBlockXp({ challengeRating: 0.5 })).toBe(100);
    expect(statBlockXp({})).toBe(0);
  });
});
