import { describe, expect, it } from 'vitest';
import { emptyPlayState, type PlayLimits } from '../state';
import { castWithSlot, slotOptions, slotShape, slotShapeCorners } from '../spellSlots';

const limits = (slots: number[], pact: PlayLimits['pact'] = null): PlayLimits => ({
  maxHp: 20,
  conModifier: 0,
  slots,
  pact,
  hitDice: [],
  uses: [],
  freeCasts: [],
});

describe('slotOptions', () => {
  it('lists slots of the spell level and above that have one left, lowest first', () => {
    const state = { ...emptyPlayState(), spentSlots: [4, 1, 0] };
    expect(slotOptions(state, limits([4, 3, 2]), 1)).toEqual([
      { kind: 'slot', level: 2, left: 2 },
      { kind: 'slot', level: 3, left: 2 },
    ]);
    expect(slotOptions(state, limits([4, 3, 2]), 3)).toEqual([{ kind: 'slot', level: 3, left: 2 }]);
  });

  it('needs no slot for cantrips', () => {
    expect(slotOptions(emptyPlayState(), limits([2]), 0)).toEqual([]);
  });

  it('adds Pact Magic slots after regular slots of the same level', () => {
    const options = slotOptions(emptyPlayState(), limits([4, 2], { count: 2, level: 2 }), 2);
    expect(options).toEqual([
      { kind: 'slot', level: 2, left: 2 },
      { kind: 'pact', level: 2, left: 2 },
    ]);
    expect(slotOptions(emptyPlayState(), limits([], { count: 2, level: 2 }), 3)).toEqual([]);
  });
});

describe('casts without a spell slot', () => {
  const free: PlayLimits = {
    ...limits([2]),
    uses: [{ key: 'free-find-familiar', name: { en: 'Find Familiar' }, max: 1, recharge: 'long' }],
    freeCasts: [{ spell: 'srd:spell:find-familiar', key: 'free-find-familiar', max: 1, counter: false }],
  };

  it('offers the free cast first, then the slots, and spends the free cast', () => {
    const options = slotOptions(emptyPlayState(), free, 1, 'srd:spell:find-familiar');
    expect(options).toEqual([
      { kind: 'free', key: 'free-find-familiar', left: 1, level: 1 },
      { kind: 'slot', level: 1, left: 2 },
    ]);
    const state = castWithSlot(emptyPlayState(), free, options[0]);
    expect(state.spentUses['free-find-familiar']).toBe(1);
    expect(slotOptions(state, free, 1, 'srd:spell:find-familiar')).toEqual([{ kind: 'slot', level: 1, left: 2 }]);
  });

  it('spends a class counter such as Favored Enemy, limited by the counter', () => {
    const ranger: PlayLimits = {
      ...limits([2]),
      uses: [{ key: 'favored-enemy', name: { en: 'Favored Enemy' }, max: 2, recharge: 'long' }],
      freeCasts: [{ spell: 'srd:spell:hunters-mark', key: 'favored-enemy', max: 2, counter: true }],
    };
    const state = { ...emptyPlayState(), spentUses: { 'favored-enemy': 1 } };
    const [first] = slotOptions(state, ranger, 1, 'srd:spell:hunters-mark');
    expect(first).toEqual({ kind: 'free', key: 'favored-enemy', left: 1, level: 1 });
    expect(castWithSlot(state, ranger, first).spentUses['favored-enemy']).toBe(2);
  });
});

describe('castWithSlot', () => {
  it('spends one slot of the chosen level or one Pact Magic slot', () => {
    const own = limits([4, 3], { count: 2, level: 1 });
    const state = castWithSlot(emptyPlayState(), own, { kind: 'slot', level: 2, left: 3 });
    expect(state.spentSlots[1]).toBe(1);
    expect(state.spentSlots[0] ?? 0).toBe(0);
    expect(castWithSlot(state, own, { kind: 'pact', level: 1, left: 2 }).spentPact).toBe(1);
  });

  it('never spends more slots than the level has', () => {
    const state = { ...emptyPlayState(), spentSlots: [1] };
    expect(castWithSlot(state, limits([1]), { kind: 'slot', level: 1, left: 1 }).spentSlots[0]).toBe(1);
  });
});

describe('slot shapes', () => {
  it('is a circle for one or two slots and has one corner per slot above', () => {
    expect([1, 2, 3, 4, 5, 9, 20].map(slotShapeCorners)).toEqual([0, 0, 3, 4, 5, 9, 12]);
  });

  it('fills the box with a square standing on a side', () => {
    const square = slotShape(4);
    expect(square.outer).toBe('polygon(100% 0%, 100% 100%, 0% 100%, 0% 0%)');
    expect(square.center).toEqual({ x: 50, y: 50 });
    expect(square.from).toBe(45);
  });

  it('puts a triangle on its base with the corner at the top and the center below the middle', () => {
    const triangle = slotShape(3);
    expect(triangle.from).toBe(0);
    expect(triangle.outer.startsWith('polygon(50% ')).toBe(true);
    expect(triangle.center.x).toBe(50);
    expect(triangle.center.y).toBeGreaterThan(50);
  });

  it('uses circles for one or two slots', () => {
    expect(slotShape(2).outer).toBe('circle(50% at 50% 50%)');
    expect(slotShape(1, 5).inner).toBe('circle(45% at 50% 50%)');
  });
});
