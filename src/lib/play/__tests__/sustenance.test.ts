import { describe, expect, it } from 'vitest';
import { drink, eat, endDay, parseLiquids, parseSustenance } from '../sustenance';
import { emptyPlayState, isDead, longRestEndingDay, type PlayLimits } from '../state';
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

describe('the Long Rest ends the day', () => {
  const limits: PlayLimits = { maxHp: 10, conModifier: 0, slots: [], pact: null, hitDice: [], uses: [], freeCasts: [] };
  const base = { ...emptyPlayState(), damage: 4, exhaustion: 2 };

  it('leaves characters alone who keep no track of food and water', () => {
    const { state, day } = longRestEndingDay(base, limits, needs);
    expect(day).toBeNull();
    expect(state).toMatchObject({ damage: 0, exhaustion: 1 });
    expect(state.sustenance).toBeUndefined();
  });

  it('starts the meters over after a day with enough food and water, and the rest removes a level', () => {
    const { state, day } = longRestEndingDay({ ...base, sustenance: drink(eat(undefined, 1), 1) }, limits, needs);
    expect(day).toMatchObject({ gained: 0, thirsty: false });
    expect(state).toMatchObject({ damage: 0, exhaustion: 1, sustenance: { food: 0, water: 0, fasting: 0 } });
  });

  it('adds the day\'s Exhaustion and keeps the level the rest would remove', () => {
    // Too little water: one level; some food but less than half and a failed save: one more
    const thirsty = { ...base, sustenance: drink(eat(undefined, 0.25), 0.25) };
    expect(longRestEndingDay(thirsty, limits, needs, {}, 7)).toMatchObject({ state: { exhaustion: 4, damage: 0 }, day: { gained: 2, thirsty: true, hungry: true } });
    // A passed save, or one that couldn't be rolled here, adds nothing
    expect(longRestEndingDay(thirsty, limits, needs, {}, 10)).toMatchObject({ state: { exhaustion: 3 }, day: { gained: 1, hungry: false } });
    expect(longRestEndingDay(thirsty, limits, needs)).toMatchObject({ state: { exhaustion: 3 }, day: { gained: 1 } });
  });

  it('ends no day and forgets the meters where the campaign keeps no track of provisions', () => {
    const { state, day } = longRestEndingDay({ ...base, sustenance: { food: 0, water: 0, fasting: 9 } }, limits, null);
    expect(day).toBeNull();
    expect(state).toMatchObject({ damage: 0, exhaustion: 1 });
    expect(state).not.toHaveProperty('sustenance');
  });

  it('can end in death by Exhaustion, and a dead character neither rests nor ends a day', () => {
    const { state } = longRestEndingDay({ ...base, exhaustion: 5, sustenance: { food: 0, water: 0, fasting: 4 } }, limits, needs);
    expect(state.exhaustion).toBe(6);
    expect(isDead(state)).toBe(true);
    expect(longRestEndingDay(state, limits, needs)).toEqual({ state, day: null });
  });
});
