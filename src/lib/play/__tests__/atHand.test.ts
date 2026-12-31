import { describe, expect, it } from 'vitest';
import type { WeaponAttack } from '../attacks';
import { atHand } from '../atHand';
import type { SpellbookEntry } from '../spellbook';

const attack = (ref: string, condition?: string): WeaponAttack => ({ ref, attackBonus: 5, damage: '1d6+3', versatile: null, damageType: 'slashing', proficient: true, damagePercent: 100, unusable: false, ...(condition ? { condition } : {}) });
const spell = (ref: string, more: Partial<SpellbookEntry> = {}): SpellbookEntry => ({ ref, level: 1, sources: [], always: false, prepared: true, bookOnly: false, ritual: false, statsKey: 'wizard', ...more });
const none = { equipped: {}, attacks: [], favorites: [], spells: [], items: [], itemOf: () => null };

describe('atHand', () => {
  it('is empty for a character with nothing in hand', () => {
    expect(atHand({ ...none, attacks: [attack('srd:item:mace')] })).toEqual({ weapons: [], spells: [], potions: [] });
  });

  it('names the weapons in the hands, main hand first, in their condition', () => {
    const attacks = [attack('srd:item:dagger'), attack('srd:item:mace', 'worn'), attack('srd:item:mace', 'new')];
    const { weapons } = atHand({ ...none, attacks, equipped: { offHand: { ref: 'srd:item:dagger' }, mainHand: { ref: 'srd:item:mace', condition: 'new' } } });
    expect(weapons).toEqual([attacks[2], attacks[0]]);
  });

  it('names two of the same weapon once and skips a shield', () => {
    const attacks = [attack('srd:item:dagger')];
    expect(atHand({ ...none, attacks, equipped: { mainHand: { ref: 'srd:item:dagger' }, offHand: { ref: 'srd:item:dagger' } } }).weapons).toHaveLength(1);
    expect(atHand({ ...none, attacks, equipped: { offHand: { ref: 'srd:item:shield' } } }).weapons).toEqual([]);
  });

  it('keeps the order of the favorites and leaves out what can not be cast now', () => {
    const spells = [spell('a'), spell('b'), spell('book', { bookOnly: true, prepared: false }), spell('rite', { bookOnly: true, prepared: false, ritual: true })];
    expect(atHand({ ...none, spells, favorites: ['b', 'gone', 'book', 'rite', 'a'] }).spells.map((entry) => entry.ref)).toEqual(['b', 'rite', 'a']);
  });

  it('finds healing potions among the items', () => {
    const items = [{ ref: 'srd:item:rope', quantity: 1 }, { name: 'A letter', quantity: 1 }, { ref: 'potion', quantity: 2 }];
    const itemOf = (ref: string) => (ref === 'potion' ? ({ ref, data: { use: { category: 'consumable', consume: { verb: 'drink', heal: '2d4+2' } } } } as never) : null);
    expect(atHand({ ...none, items, itemOf }).potions).toEqual([{ ref: 'potion', quantity: 2 }]);
  });
});
