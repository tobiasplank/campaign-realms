import { describe, expect, it } from 'vitest';
import { addTrayDie, trayCounts } from '../diceTray';

describe('dice tray', () => {
  it('stacks clicks on the same die', () => {
    let formula = '';
    formula = addTrayDie(formula, 6, 'd');
    formula = addTrayDie(formula, 6, 'd');
    formula = addTrayDie(formula, 8, 'd');
    expect(formula).toBe('2d6+1d8');
    expect(trayCounts(formula)).toEqual({ 6: 2, 8: 1 });
  });

  it('reads edited text, German notation and modifiers', () => {
    expect(trayCounts('3W6 + 2 + d20')).toEqual({ 6: 3, 20: 1 });
    expect(addTrayDie('3W6+2', 6, 'W')).toBe('4W6+2');
    expect(addTrayDie('1d4+3', 10, 'd')).toBe('1d4+3+1d10');
  });

  it('leaves subtracted dice and other sizes alone', () => {
    expect(trayCounts('2d6-1d6+1d7')).toEqual({ 6: 2 });
    expect(addTrayDie('-1d6', 6, 'd')).toBe('-1d6+1d6');
  });
});
