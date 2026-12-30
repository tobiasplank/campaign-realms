import { describe, expect, it } from 'vitest';
import { uuidV7 } from '../../crypto/campaignContent';
import { defaultCurrencyBook } from '../../campaign/currency';
import { INVENTORY_VERSION, parseInventoryChange } from '../../campaign/inventory';
import { defaultConditionSettings } from '../../items/conditions';
import { ammoCount, ammoLevel, changesInForce, shotLine, spentAmmo } from '../ammunition';

const bow = { item: 'srd:item:shortbow', quantity: 1 };
const good = { item: 'srd:item:arrows', quantity: 2, condition: 'good' };
const worn = { item: 'srd:item:arrows', quantity: 1, condition: 'worn' };

describe('ammunition', () => {
  it('counts the pieces of every condition', () => {
    expect(ammoCount([bow, good, worn], 'srd:item:arrows')).toBe(3);
    expect(ammoCount([bow], 'srd:item:arrows')).toBe(0);
  });

  it('says when it runs out', () => {
    expect([0, 1, 3, 4].map(ammoLevel)).toEqual(['none', 'low', 'low', 'enough']);
  });

  it('takes from a line that still has a piece after the shots under way', () => {
    const lines = [bow, good, worn];
    expect([0, 1, 2, 3].map((shots) => shotLine(lines, 'srd:item:arrows', shots))).toEqual([good, good, worn, null]);
  });
});

describe('what a search finds', () => {
  const NOW = Date.UTC(2026, 11, 30, 20);
  const ref = 'srd:item:arrows';
  const entry = (kind: 'use' | 'recover', quantity: number, ago = 1000, item = ref) => ({ id: uuidV7(NOW - ago), kind, items: [{ ref: item, quantity }] });
  const shots = (count: number, ago?: number) => Array.from({ length: count }, () => entry('use', -1, ago));

  it('is half of the shots, rounded down', () => {
    expect(spentAmmo(shots(9), ref, NOW)).toMatchObject({ shots: 9, found: 4 });
    expect(spentAmmo(shots(1), ref, NOW)).toBeNull();
    expect(spentAmmo([], ref, NOW)).toBeNull();
  });

  it('leaves out other ammunition, pieces taken out by hand and shots of another day', () => {
    const changes = [...shots(2), entry('use', -1, 1000, 'srd:item:bolts'), entry('use', -5), ...shots(4, 13 * 3_600_000)];
    expect(spentAmmo(changes, ref, NOW)).toMatchObject({ shots: 2, found: 1 });
  });

  it('starts anew after a search and after shots left behind', () => {
    expect(spentAmmo([...shots(8), entry('recover', 4), ...shots(3)], ref, NOW)).toMatchObject({ shots: 3, found: 1 });
    const before = shots(8);
    expect(spentAmmo(before, ref, NOW, [before[7].id])).toBeNull();
    expect(spentAmmo([...before, ...shots(2)], ref, NOW, [before[7].id])).toMatchObject({ shots: 2, found: 1 });
  });

  it('offers no shot that was fired with nothing left', () => {
    const booked = shots(4).map((shot) => ({ ...parseInventoryChange({ v: INVENTORY_VERSION, coins: {}, reason: '', characterId: uuidV7(NOW), ...shot })!, strict: true as const }));
    const equipment = { items: [{ item: ref, quantity: 3 }], coins: 0 };
    const counted = changesInForce(equipment, { changes: booked, book: defaultCurrencyBook(), conditions: defaultConditionSettings() });
    expect(counted).toHaveLength(3);
    expect(spentAmmo(counted, ref, NOW)).toMatchObject({ shots: 3, found: 1 });
  });
});
