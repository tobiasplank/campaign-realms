import { describe, expect, it } from 'vitest';
import { diceFormula, parseRollMessage, rollTotal, ROLL_MESSAGE_VERSION } from '../rollStream';

const roll = { v: ROLL_MESSAGE_VERSION, characterName: 'Mira', occasion: { kind: 'hit-points', level: 3 }, formula: '1d8', groups: [[6]] };

describe('parseRollMessage', () => {
  it('accepts rolls of this version', () => {
    expect(parseRollMessage(roll)).toEqual(roll);
    expect(parseRollMessage({ ...roll, occasion: { kind: 'ability-scores' }, formula: '4d6', groups: [[1, 2, 3, 4], [6, 6, 6, 6]] })).not.toBeNull();
    expect(rollTotal(roll)).toBe(6);
    expect(diceFormula([8, 8, 6])).toBe('2d8+1d6');
  });

  it('rejects unknown keys, wrong versions, sizes and dice', () => {
    expect(parseRollMessage({ ...roll, extra: true })).toBeNull();
    expect(parseRollMessage({ ...roll, occasion: { kind: 'hit-points', level: 3, extra: 1 } })).toBeNull();
    expect(parseRollMessage({ ...roll, occasion: { kind: 'ability-scores', level: 2 } })).toBeNull();
    expect(parseRollMessage({ ...roll, occasion: { kind: 'hit-points', level: 21 } })).toBeNull();
    expect(parseRollMessage({ ...roll, v: 2 })).toBeNull();
    expect(parseRollMessage({ ...roll, formula: '1d8; drop' })).toBeNull();
    expect(parseRollMessage({ ...roll, characterName: 'x'.repeat(201) })).toBeNull();
    expect(parseRollMessage({ ...roll, groups: [] })).toBeNull();
    expect(parseRollMessage({ ...roll, groups: [[0]] })).toBeNull();
    expect(parseRollMessage({ ...roll, groups: [Array(41).fill(1)] })).toBeNull();
    expect(parseRollMessage(null)).toBeNull();
  });
});
