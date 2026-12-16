import { describe, expect, it } from 'vitest';
import { keptDie, rerollChoices, spendReroll } from '../rerolls';
import { emptyPlayState, type PlayLimits } from '../state';

// Invented trait "Test luck": two re-rolls per Long Rest
const own = { name: { en: 'Test luck' }, rolls: ['attack', 'save'] as const, whose: 'own' as const, use: 'feat:test|luck', keep: 'choose' as const };
const against = { name: { en: 'Test ward' }, rolls: ['attack'] as const, whose: 'against' as const, use: 'feat:test|ward', keep: 'better' as const };
const limits: PlayLimits = {
  maxHp: 10,
  conModifier: 0,
  slots: [],
  pact: null,
  hitDice: [],
  uses: [
    { key: 'feat:test|luck', name: { en: 'Test luck' }, max: 2, recharge: 'long' },
    { key: 'feat:test|ward', name: { en: 'Test ward' }, max: 1, recharge: 'short' },
  ],
  freeCasts: [],
};

describe('re-roll choices (M9)', () => {
  it('lists the traits that fit the roll and have uses left', () => {
    const state = emptyPlayState();
    expect(rerollChoices([own, against], state, limits, 'attack', 'own')).toEqual([{ trait: own, left: 2 }]);
    expect(rerollChoices([own, against], state, limits, 'attack', 'against')).toEqual([{ trait: against, left: 1 }]);
    expect(rerollChoices([own, against], state, limits, 'check', 'own')).toEqual([]);
    const spent = spendReroll(state, limits, against)!;
    expect(rerollChoices([own, against], spent, limits, 'attack', 'against')).toEqual([]);
    expect(spendReroll(spent, limits, against)).toBeNull();
    expect(rerollChoices([{ ...own, use: 'gone' }], state, limits, 'attack', 'own')).toEqual([]);
  });

  it('keeps the die by the rule', () => {
    expect(keptDie('new', 'own', 15, 2)).toBe('new');
    expect(keptDie('better', 'own', 15, 2)).toBe('old');
    expect(keptDie('better', 'own', 5, 12)).toBe('new');
    expect(keptDie('better', 'against', 15, 2)).toBe('new');
    expect(keptDie('better', 'against', 2, 15)).toBe('old');
    expect(keptDie('choose', 'own', 15, 2, 'old')).toBe('old');
    expect(keptDie('choose', 'own', 15, 2)).toBe('new');
  });
});
