import { describe, expect, it } from 'vitest';
import { STANDARD_STAGES } from '../conditions';
import { lootCondition, matchGear, mergeLoot } from '../loot';

const items = [
  { ref: 'srd:item:leather-armor', label: 'Leather Armor' },
  { ref: 'srd:item:scimitar', label: 'Scimitar' },
  { ref: 'srd:item:light-crossbow', label: 'Light Crossbow' },
  { ref: 'srd:item:javelin', label: 'Javelin' },
  { ref: 'srd:item:thieves-tools', label: 'Thieves’ Tools' },
  { ref: 'srd:item:lederruestung', label: 'Lederrüstung' },
];

describe('loot', () => {
  it('matches gear lines by name', () => {
    expect(matchGear('Leather Armor, Light Crossbow, Scimitar', items)).toEqual([
      { ref: 'srd:item:leather-armor', quantity: 1 },
      { ref: 'srd:item:light-crossbow', quantity: 1 },
      { ref: 'srd:item:scimitar', quantity: 1 },
    ]);
    expect(matchGear("Javelins (6), Thieves' Tools, Holy Symbol", items)).toEqual([
      { ref: 'srd:item:javelin', quantity: 6 },
      { ref: 'srd:item:thieves-tools', quantity: 1 },
    ]);
    expect(matchGear('Lederrüstung und Krummsäbel', items)).toEqual([{ ref: 'srd:item:lederruestung', quantity: 1 }]);
    expect(matchGear('', items)).toEqual([]);
  });

  it('rolls conditions, mostly worn, armor one stage worse', () => {
    expect(lootCondition([], () => 0)).toBeNull();
    expect(lootCondition(STANDARD_STAGES, () => 0)?.id).toBe('excellent');
    expect(lootCondition(STANDARD_STAGES, () => 0.5)?.id).toBe('worn');
    expect(lootCondition(STANDARD_STAGES, () => 0.999)?.id).toBe('broken');
    expect(lootCondition(STANDARD_STAGES, () => 0.5, true)?.id).toBe('badly-worn');
    expect(lootCondition(STANDARD_STAGES, () => 0.999, true)?.id).toBe('broken');
  });

  it('merges lines of the same item and stage', () => {
    expect(
      mergeLoot([
        { ref: 'a', quantity: 1, condition: 'worn' },
        { ref: 'a', quantity: 2, condition: 'worn' },
        { ref: 'a', quantity: 1, condition: 'good' },
      ]),
    ).toEqual([
      { ref: 'a', quantity: 3, condition: 'worn' },
      { ref: 'a', quantity: 1, condition: 'good' },
    ]);
  });
});
