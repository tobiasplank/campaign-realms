import { describe, expect, it, vi } from 'vitest';
import { joinRolls, openRollList, registerRollCard, registerRollList, showRoll, type ShownRoll } from '../rollCard';

const roll: ShownRoll = {
  entry: { id: 'a', at: 1, kind: 'skill', source: '', label: 'Stealth', formula: '1d20+7', mode: 'normal', dice: [12], modifier: 7, total: 19 },
  shared: false,
};
const free = () => false;

describe('where a roll shows', () => {
  it('goes to the newest card, and to the caller once none stands', () => {
    const seen: string[] = [];
    const first = registerRollCard(() => seen.push('first'));
    const second = registerRollCard(() => seen.push('second'));
    const show = () => showRoll(roll, () => seen.push('toast'), free);
    show();
    second();
    show();
    first();
    first();
    show();
    expect(seen).toEqual(['second', 'first', 'toast']);
  });

  it('leaves the roll to the caller while a window covers the page, and waits for one that closes with the roll', () => {
    vi.useFakeTimers();
    const seen: string[] = [];
    const leave = registerRollCard(() => seen.push('card'));
    let covered = true;
    showRoll(roll, () => seen.push('toast'), () => covered);
    expect(seen).toEqual([]);
    vi.runAllTimers();
    expect(seen).toEqual(['toast']);
    showRoll(roll, () => seen.push('toast'), () => covered);
    covered = false;
    vi.runAllTimers();
    expect(seen).toEqual(['toast', 'card']);
    leave();
    vi.useRealTimers();
  });

  it('shows the rolls of one group together', () => {
    const of = {};
    const one = (id: string, group?: ShownRoll['group']): ShownRoll => ({ ...roll, entry: { ...roll.entry, id }, ...(group ? { group } : {}) });
    const ids = (rolls: readonly ShownRoll[]) => rolls.map(({ entry }) => entry.id);
    const both = joinRolls(joinRolls([one('x')], one('fire', { of, part: 'Fire' })), one('radiant', { of, part: 'Radiant' }));
    expect(ids(both)).toEqual(['fire', 'radiant']);
    expect(ids(joinRolls(both, one('fire2', { of, part: 'Fire', replaces: 'fire' })))).toEqual(['fire2', 'radiant']);
    expect(ids(joinRolls(both, one('next', { of: {}, part: 'Fire' })))).toEqual(['next']);
    expect(ids(joinRolls(both, one('plain')))).toEqual(['plain']);
  });

  it('counts a use spent on one roll of a group for the others too', () => {
    const of = {};
    const offer = (left: number): ShownRoll['action'] => (left < 1 ? undefined : { label: String(left), run: () => {}, spent: () => offer(left - 1) });
    const one = (id: string, left: number, replaces?: string): ShownRoll => {
      const action = offer(left);
      return { ...roll, entry: { ...roll.entry, id }, group: { of, part: id, ...(replaces ? { replaces } : {}) }, ...(action ? { action } : {}) };
    };
    const left = (rolls: readonly ShownRoll[]) => rolls.map(({ action }) => action?.label);
    const three = [one('fire', 2), one('cold', 2), one('acid', 2)];
    const once = joinRolls(three, one('fire2', 0, 'fire'));
    expect(left(once)).toEqual([undefined, '1', '1']);
    expect(left(joinRolls(once, one('cold2', 0, 'cold')))).toEqual([undefined, undefined, undefined]);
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
