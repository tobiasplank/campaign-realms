import { describe, expect, it } from 'vitest';
import { drink, eat, endDay, parseLiquids, parseSustenance } from '../sustenance';
import { carriedWeight, carryingCapacity, dailyNeeds, itemLength, itemWeight, waterIn } from '../../items/load';
import { ref, srd } from '../../rules/srd521/__tests__/fixtures';

const itemOf = (id: string) => srd.get('item', id);
const needs = dailyNeeds('medium');

describe('food and water of the day', () => {
  it('applies the SRD consequences at the end of the day', () => {
    expect(endDay(drink(eat(undefined, 1), 1), needs)).toMatchObject({ exhaustion: 0, foodSave: false, next: { food: 0, water: 0, fasting: 0 } });
    // Some food but less than half: a Constitution save; too little water: one level
    expect(endDay(drink(eat(undefined, 0.25), 0.25), needs)).toMatchObject({ exhaustion: 1, foodSave: true, thirsty: true });
    // Five days without any food
    let state = drink(undefined, 1);
    for (let day = 0; day < 4; day++) state = { ...endDay(state, needs).next, water: 1 };
    const fifth = endDay(state, needs);
    expect(fifth).toMatchObject({ starving: true, exhaustion: 1, next: { fasting: 5 } });
    expect(parseSustenance({ food: 0.5, water: 1, fasting: 2 })).toEqual({ food: 0.5, water: 1, fasting: 2 });
    expect(parseSustenance({ food: -1, water: 1, fasting: 0 })).toBeNull();
    expect(parseLiquids({ [ref('item', 'waterskin')]: 2 })).toEqual({ [ref('item', 'waterskin')]: 2 });
  });
});

describe('weight, length and liquid', () => {
  it('weighs every item, coins and the water in containers', () => {
    expect(itemWeight(itemOf(ref('item', 'ink')))).toBeGreaterThan(0);
    expect(itemWeight(itemOf(ref('item', 'waterskin')))).toBe(1);
    expect(itemLength(itemOf(ref('item', 'rope')))).toBe(50);
    expect(waterIn('x', 2, 4, undefined)).toBe(8);
    expect(waterIn('x', 2, 4, { x: 3 })).toBe(3);
    // Rope 5 lb, a full waterskin 1 + 4 lb, 100 coins 2 lb
    expect(carriedWeight([{ ref: ref('item', 'rope'), quantity: 1 }, { ref: ref('item', 'waterskin'), quantity: 1 }], itemOf, 100, undefined)).toBe(12);
    expect(carryingCapacity(10, 'medium')).toBe(150);
    expect(carryingCapacity(10, 'tiny')).toBe(75);
  });
});
