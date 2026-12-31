/** What a roll in the column "At the table" shows (redesign, stage 5) */
import { describe, expect, it } from 'vitest';
import { getTranslations } from '../../../../i18n';
import type { StreamRoll } from '../../../../lib/campaign/rollStream';
import { rollView } from '../rollLine';

const roll = (formula: string, die: number, modifier: number): StreamRoll => ({
  id: 'r', senderId: 'u', senderName: 'jonas', createdAt: '2020-01-01T12:00:00Z', characterName: 'Bram Eisenhand',
  occasion: { kind: 'sheet', label: 'Wahrnehmung' }, formula, groups: [[die]], modifier, total: die + modifier,
} as StreamRoll);
const shown = (formula: string, die: number, modifier: number) => rollView(roll(formula, die, modifier), getTranslations('de'));

describe('rollView', () => {
  it('names the bonus the result contains', () => {
    expect(shown('1d20+6', 12, 6)).toMatchObject({ formula: '1W20+6', result: '18' });
    expect(shown('1d20', 12, 6)).toMatchObject({ formula: '1W20+6', result: '18' });
    expect(shown('1d20', 12, -1)).toMatchObject({ result: '11' });
    expect(shown('1d20', 12, -1).formula).not.toBe('1W20');
  });

  it('adds nothing to a roll without a bonus', () => {
    expect(shown('1d20', 12, 0)).toMatchObject({ formula: '1W20', result: '12' });
  });
});
