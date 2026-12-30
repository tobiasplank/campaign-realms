import { describe, expect, it } from 'vitest';
import type { ActionCost } from '../events';
import { bySpellRank, freeCosts, groupOf, secondAttack, secondGroup, type FieldTurn } from '../fieldGroups';

const own = (...spent: ActionCost[]): FieldTurn => ({ own: true, spent });
const other = (...spent: ActionCost[]): FieldTurn => ({ own: false, spent });
const record = (name: string, withdrawn = false) => ({ name, ...(withdrawn ? { withdrawn: true as const } : {}) });

describe('what fits now and what comes later', () => {
  it('has action and Bonus Action on the own turn, the Reaction outside it', () => {
    expect(freeCosts(own())).toEqual(['action', 'bonus']);
    expect(freeCosts(other())).toEqual(['reaction']);
    expect(groupOf('reaction', own())).toBe('later');
    expect(groupOf('action', other())).toBe('later');
  });

  it('moves what is used up to later', () => {
    expect(freeCosts(own('action'))).toEqual(['bonus']);
    expect(freeCosts(own('action', 'bonus'))).toEqual([]);
    expect(freeCosts(other('reaction'))).toEqual([]);
  });
});

describe('the second attack with a Light weapon', () => {
  const light = ['Shortsword', 'Dagger'];
  const second = ['Shortsword, second weapon', 'Dagger, second weapon'];

  it('waits for an attack with a Light weapon, opens after it and counts once', () => {
    expect(secondAttack([], light, second)).toBe('waits');
    expect(secondAttack([record('Shortbow')], light, second)).toBe('waits');
    expect(secondAttack([record('Shortsword')], light, second)).toBe('open');
    expect(secondAttack([record('Shortsword (Sneak Attack)')], light, second)).toBe('open');
    expect(secondAttack([record('Shortsword'), record('Dagger, second weapon')], light, second)).toBe('used');
  });

  it('forgets attacks that were taken back', () => {
    expect(secondAttack([record('Shortsword', true)], light, second)).toBe('waits');
    expect(secondAttack([record('Shortsword'), record('Dagger, second weapon', true)], light, second)).toBe('open');
  });

  it('costs the Bonus Action without Nick', () => {
    expect(secondGroup('waits', 'bonus', own())).toBe('later');
    expect(secondGroup('open', 'bonus', own('action'))).toBe('now');
    expect(secondGroup('open', 'bonus', own('action', 'bonus'))).toBe('later');
    expect(secondGroup('used', 'bonus', own('action'))).toBe('later');
  });

  it('stands beside the action with Nick, also when the action and the Bonus Action are spent', () => {
    expect(secondGroup('waits', undefined, own())).toBe('now');
    expect(secondGroup('open', undefined, own('action', 'bonus'))).toBe('now');
    expect(secondGroup('waits', undefined, own('action'))).toBe('later');
    expect(secondGroup('used', undefined, own('action'))).toBe('later');
    expect(secondGroup('open', undefined, other())).toBe('later');
  });
});

it('puts free spells first, then the ones cast most, then low levels', () => {
  const list = [
    { id: 'a', free: false, casts: 0, level: 0 },
    { id: 'b', free: false, casts: 2, level: 3 },
    { id: 'c', free: true, casts: 0, level: 2 },
    { id: 'd', free: false, casts: 0, level: 0 },
  ];
  expect(list.sort(bySpellRank).map((entry) => entry.id)).toEqual(['c', 'b', 'a', 'd']);
});
