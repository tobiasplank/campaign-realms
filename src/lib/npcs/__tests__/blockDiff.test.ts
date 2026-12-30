import { describe, expect, it } from 'vitest';
import { differingLines } from '../blockDiff';

const line = (key: string, text: string, label = key) => ({ key, label, text });

describe('the differences of two stat blocks', () => {
  it('leaves out what is the same and names what one side lacks', () => {
    const mine = [line('armor', '15'), line('speed', '30 ft'), line('actions/pistol', 'Hit: 8', 'Pistol')];
    const theirs = [line('armor', '17'), line('speed', '30 ft'), line('actions/sword', 'Hit: 6', 'Sword')];
    expect(differingLines(mine, theirs).map(({ label, mine, theirs }) => [label, mine, theirs])).toEqual([
      ['armor', '15', '17'],
      ['Pistol', 'Hit: 8', null],
      ['Sword', null, 'Hit: 6'],
    ]);
    expect(differingLines(mine, mine)).toEqual([]);
  });

  it('puts lines only the creature has into their group', () => {
    const ids = differingLines([line('traits/a', '1'), line('actions/a', '1')], [line('traits/b', '1'), line('reactions/a', '1')]).map(({ id }) => id);
    expect(ids).toEqual(['traits/a#1', 'traits/b#1', 'actions/a#1', 'reactions/a#1']);
  });

  it('compares entries of the same name one by one', () => {
    const twice = [line('actions/claw', 'one'), line('actions/claw', 'two')];
    expect(differingLines(twice, [line('actions/claw', 'one')])).toEqual([{ id: 'actions/claw#2', label: 'actions/claw', mine: 'two', theirs: null }]);
  });
});
