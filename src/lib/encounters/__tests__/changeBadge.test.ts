/** The number beside a line of the fight (redesign, stage 5) */
import { expect, it } from 'vitest';
import { changeBadge } from '../describe';

it('shows a hit without damage as a plain 0', () => {
  expect(changeBadge(0, false)).toEqual({ value: '0', tone: 'neutral' });
  expect(changeBadge(7, false)).toEqual({ value: '−7', tone: 'damage' });
  expect(changeBadge(5, true)).toEqual({ value: '+5', tone: 'heal' });
});
