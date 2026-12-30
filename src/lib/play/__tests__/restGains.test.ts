import { describe, expect, it } from 'vitest';
import { restGains } from '../restGains';
import { emptyPlayState, longRest, shortRest, spendHitDice, type CharacterPlayState, type PlayLimits } from '../state';

const limits: PlayLimits = {
  maxHp: 20,
  conModifier: 2,
  slots: [3, 1, 0, 0, 0, 0, 0, 0, 0],
  pact: { count: 2, level: 1 },
  hitDice: [{ die: 8, count: 3 }],
  uses: [
    { key: 'rages', name: { en: 'Rages' }, max: 3, recharge: 'short-one' },
    { key: 'sorcery-points', name: { en: 'Sorcery Points' }, max: 5, recharge: 'long' },
  ],
  freeCasts: [],
};
const tired: CharacterPlayState = {
  ...emptyPlayState(),
  damage: 12,
  spentSlots: [2, 1, 0, 0, 0, 0, 0, 0, 0],
  spentPact: 2,
  spentHitDice: { 8: 1 },
  spentUses: { rages: 2, 'sorcery-points': 4 },
  exhaustion: 2,
};

describe('restGains', () => {
  it('names what a Short Rest brings back', () => {
    expect(restGains(tired, shortRest(tired, limits), limits)).toEqual({
      hp: { before: 8, now: 8 },
      tempHp: 0,
      rows: [
        { kind: 'pact', level: 1, gained: 2, left: 2, max: 2 },
        { kind: 'use', key: 'rages', gained: 1, left: 2, max: 3 },
      ],
      exhaustion: null,
    });
  });

  it('counts the hit points of Hit Dice, and dice spent are no gain', () => {
    const { state } = spendHitDice(tired, limits, 8, [5])!;
    const gains = restGains(tired, shortRest(state, limits), limits);
    expect(gains.hp).toEqual({ before: 8, now: 15 });
    expect(gains.rows.some((row) => row.kind === 'hit-dice')).toBe(false);
  });

  it('names all a Long Rest brings back, with the Exhaustion it takes', () => {
    const gains = restGains(tired, longRest(tired, limits), limits);
    expect(gains.hp).toEqual({ before: 8, now: 20 });
    expect(gains.rows.map(({ kind, gained, left }) => [kind, gained, left])).toEqual([
      ['slots', 2, 3],
      ['slots', 1, 1],
      ['pact', 2, 2],
      ['use', 2, 3],
      ['use', 4, 5],
      ['hit-dice', 1, 3],
    ]);
    expect(gains.exhaustion).toEqual({ before: 2, now: 1 });
  });

  it('is empty when nothing was used, also with more spent than a changed sheet allows', () => {
    const fresh = emptyPlayState();
    expect(restGains(fresh, longRest(fresh, limits), limits).rows).toEqual([]);
    const over = { ...fresh, spentUses: { rages: 9 } };
    expect(restGains(over, longRest(over, limits), limits).rows).toEqual([{ kind: 'use', key: 'rages', gained: 3, left: 3, max: 3 }]);
  });
});
