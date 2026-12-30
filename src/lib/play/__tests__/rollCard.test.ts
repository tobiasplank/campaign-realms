import { describe, expect, it } from 'vitest';
import { openRollList, registerRollCard, registerRollList, showRoll, type ShownRoll } from '../rollCard';

const roll: ShownRoll = {
  entry: { id: 'a', at: 1, kind: 'skill', source: '', label: 'Stealth', formula: '1d20+7', mode: 'normal', dice: [12], modifier: 7, total: 19 },
  shared: false,
};
const free = () => false;

describe('where a roll shows', () => {
  it('goes to the newest card, and nowhere once none stands', () => {
    const seen: string[] = [];
    const first = registerRollCard(() => seen.push('first'));
    const second = registerRollCard(() => seen.push('second'));
    expect(showRoll(roll, free)).toBe(true);
    second();
    expect(showRoll(roll, free)).toBe(true);
    first();
    first();
    expect(showRoll(roll, free)).toBe(false);
    expect(seen).toEqual(['second', 'first']);
  });

  it('leaves the roll to the caller while a window covers the page', () => {
    const seen: ShownRoll[] = [];
    const leave = registerRollCard((shown) => seen.push(shown));
    expect(showRoll(roll, () => true)).toBe(false);
    leave();
    expect(seen).toEqual([]);
  });

  it('opens the list of rolls where the page has one', () => {
    expect(openRollList()).toBe(false);
    let opened = 0;
    const leave = registerRollList(() => opened++);
    expect(openRollList()).toBe(true);
    leave();
    expect(opened).toBe(1);
  });
});
