import { describe, expect, it } from 'vitest';
import { bothHands, equip, fitsSlot, handednessOf, healingOf, isConsumable, parseEquipped, setGrip, stowFuel, unequip, wornFromLines, wornFromState, wornNow } from '../equipment';
import { slotFor } from '../slotFor';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { fighterBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';

const itemOf = (id: string) => srd.get('item', id);
const chain = ref('item', 'chain-mail');
const leather = ref('item', 'leather-armor');
const shield = ref('item', 'shield');
const greatsword = ref('item', 'greatsword');
const dagger = ref('item', 'dagger');
const rope = ref('item', 'rope');

describe('paper doll slots', () => {
  it('fits items by kind', () => {
    expect(fitsSlot(itemOf(chain), 'chest')).toBe(true);
    expect(fitsSlot(itemOf(shield), 'chest')).toBe(false);
    expect(fitsSlot(itemOf(shield), 'offHand')).toBe(true);
    expect(fitsSlot(itemOf(greatsword), 'offHand')).toBe(false);
    expect(fitsSlot(itemOf(dagger), 'offHand')).toBe(true);
    expect(fitsSlot(itemOf(rope), 'belt')).toBe(false);
    expect(fitsSlot(itemOf(ref('item', 'robe')), 'cloak')).toBe(true);
    expect(fitsSlot(itemOf(ref('item', 'robe')), 'neck')).toBe(false);
    expect(fitsSlot(itemOf(ref('item', 'staff')), 'mainHand')).toBe(true);
    expect(fitsSlot(itemOf(ref('item', 'lamp')), 'offHand')).toBe(true);
    expect(fitsSlot(itemOf(ref('item', 'ink')), 'mainHand')).toBe(false);
    expect(fitsSlot(itemOf(ref('item', 'oil')), 'mainHand')).toBe(false);
    expect(fitsSlot(itemOf(dagger), 'belt')).toBe(false);
    expect(fitsSlot(null, 'neck')).toBe(false);
  });

  it('keeps both hands for a Two-Handed weapon and moves a single item', () => {
    let worn = equip({}, 'offHand', { ref: shield }, 1, itemOf);
    worn = equip(worn, 'mainHand', { ref: greatsword }, 1, itemOf);
    expect(worn.offHand).toBeUndefined();
    worn = equip(worn, 'offHand', { ref: shield }, 1, itemOf);
    expect(worn.mainHand).toBeUndefined();
    // One dagger can't be in both hands; two can
    worn = equip(equip({}, 'mainHand', { ref: dagger }, 1, itemOf), 'offHand', { ref: dagger }, 1, itemOf);
    expect(worn).toEqual({ offHand: { ref: dagger } });
    worn = equip(equip({}, 'mainHand', { ref: dagger }, 2, itemOf), 'offHand', { ref: dagger }, 2, itemOf);
    expect(Object.keys(worn).sort()).toEqual(['mainHand', 'offHand']);
    expect(unequip(worn, 'offHand')).toEqual({ mainHand: { ref: dagger } });
  });

  it('holds a Versatile weapon in one or both hands', () => {
    const staff = ref('item', 'quarterstaff');
    expect(handednessOf(itemOf(staff))).toBe('versatile');
    expect(handednessOf(itemOf(greatsword))).toBe('two');
    expect(handednessOf(itemOf(dagger))).toBe('one');
    let worn = equip(equip({}, 'offHand', { ref: shield }, 1, itemOf), 'mainHand', { ref: staff }, 1, itemOf);
    expect(bothHands(worn, itemOf)).toBe(false);
    worn = setGrip(worn, 'two');
    expect(worn).toEqual({ mainHand: { ref: staff, grip: 'two' } });
    expect(bothHands(worn, itemOf)).toBe(true);
    // Taking up the Shield again puts the staff back into one hand
    worn = equip(worn, 'offHand', { ref: shield }, 1, itemOf);
    expect(worn).toEqual({ mainHand: { ref: staff }, offHand: { ref: shield } });
    expect(parseEquipped({ mainHand: { ref: staff, grip: 'two' } })).toEqual({ mainHand: { ref: staff, grip: 'two' } });
    expect(parseEquipped({ offHand: { ref: staff, grip: 'two' } })).toBeNull();
  });

  it('knows consumables and healing potions', () => {
    expect(isConsumable(itemOf(ref('item', 'potion-of-healing')))).toBe(true);
    expect(isConsumable(itemOf(ref('item', 'oil')))).toBe(false);
    expect(isConsumable(itemOf(ref('item', 'ink')))).toBe(false);
    expect(healingOf(itemOf(ref('item', 'potion-of-healing')))).toBe('2d4+2');
  });

  it('drops slots whose item is gone and parses strictly', () => {
    expect(wornNow({ chest: { ref: chain }, offHand: { ref: shield } }, (item) => (item.ref === chain ? 1 : 0))).toEqual({ chest: { ref: chain } });
    expect(parseEquipped({ chest: { ref: chain } })).toEqual({ chest: { ref: chain } });
    expect(parseEquipped({ pocket: { ref: chain } })).toBeNull();
    expect(parseEquipped({ chest: { ref: chain, extra: 1 } })).toBeNull();
  });
});

describe('Armor Class from worn items', () => {
  const build = fighterBuild();
  const carried = [
    { item: chain, quantity: 1 },
    { item: leather, quantity: 1 },
    { item: shield, quantity: 1 },
  ];

  it('counts only the worn armor and Shield once the doll was used', () => {
    const best = deriveCharacterSheet(build, srd, { carried });
    expect(best.armorClass).toMatchObject({ armor: chain, shield });
    const worn = wornFromState({ chest: { ref: leather } }, carried, false, itemOf)!;
    const sheet = deriveCharacterSheet(build, srd, { carried, worn });
    expect(sheet.armorClass).toMatchObject({ armor: leather, shield: null });
    const nothing = deriveCharacterSheet(build, srd, { carried, worn: wornFromState({}, carried, false, itemOf)! });
    expect(nothing.armorClass).toMatchObject({ armor: null, shield: null });
  });
});

describe('stowed fuel', () => {
  const lamp = 'srd:item:lamp';
  it('remembers the hours of a lamp taken off and gives them back when it is put on again', () => {
    const off = stowFuel({ offHand: { ref: lamp, fuel: 3.5 } }, {}, undefined);
    expect(off).toEqual({ equipped: {}, stowed: { [lamp]: 3.5 } });
    const on = stowFuel({}, { mainHand: { ref: lamp } }, off.stowed);
    expect(on).toEqual({ equipped: { mainHand: { ref: lamp, fuel: 3.5 } }, stowed: {} });
  });

  it('does not stow fuel when the lamp moves to the other hand or is refilled', () => {
    expect(stowFuel({ offHand: { ref: lamp, fuel: 2 } }, { mainHand: { ref: lamp, fuel: 2 } }, undefined).stowed).toEqual({});
    expect(stowFuel({ offHand: { ref: lamp, fuel: 2 } }, { offHand: { ref: lamp, fuel: 6 } }, undefined)).toEqual({ equipped: { offHand: { ref: lamp, fuel: 6 } }, stowed: {} });
  });

  it('remembers an empty lamp as empty', () => {
    expect(stowFuel({ offHand: { ref: lamp } }, {}, { [lamp]: 4 }).stowed).toEqual({ [lamp]: 0 });
    expect(stowFuel({}, { offHand: { ref: lamp } }, { [lamp]: 0 })).toEqual({ equipped: { offHand: { ref: lamp } }, stowed: {} });
  });
});

describe('stage changes of worn items', () => {
  it('keeps a worn item in its slot when it changed its condition stage', () => {
    const lines = [{ item: 'srd:item:mace', quantity: 1, condition: 'worn' }];
    expect(wornFromLines({ mainHand: { ref: 'srd:item:mace', condition: 'good' } }, lines, true)).toEqual({ mainHand: { ref: 'srd:item:mace', condition: 'worn' } });
  });

  it('still drops items that are no longer carried in any stage', () => {
    expect(wornFromLines({ mainHand: { ref: 'srd:item:mace', condition: 'good' } }, [], true)).toEqual({});
  });

  it('moves only as many slots as there are items in the new stage', () => {
    const lines = [{ item: 'srd:item:dagger', quantity: 1, condition: 'good' }, { item: 'srd:item:dagger', quantity: 1, condition: 'worn' }];
    const equipped = { mainHand: { ref: 'srd:item:dagger', condition: 'good' }, offHand: { ref: 'srd:item:dagger', condition: 'good' } };
    expect(wornFromLines(equipped, lines, true)).toEqual({ mainHand: { ref: 'srd:item:dagger', condition: 'good' }, offHand: { ref: 'srd:item:dagger', condition: 'worn' } });
  });
});


describe('where "Equip" puts an item', () => {
  const held = (...items: string[]) => items.reduce((worn, item) => equip(worn, slotFor(itemOf(item), worn, itemOf)!, { ref: item }, 9, itemOf), {});
  it('takes the slot it fits, and none for what is not worn', () => {
    expect(slotFor(itemOf(chain), {}, itemOf)).toBe('chest');
    expect(slotFor(itemOf(shield), {}, itemOf)).toBe('offHand');
    expect(slotFor(itemOf(rope), {}, itemOf)).toBeNull();
  });
  it('puts a weapon into the main hand and a second one into the off hand only when both are Light', () => {
    expect(held(dagger, dagger)).toEqual({ mainHand: { ref: dagger }, offHand: { ref: dagger } });
    expect(held(ref('item', 'longsword'), dagger)).toEqual({ mainHand: { ref: dagger } });
  });
  it('puts a torch beside a weapon, but not beside one that needs both hands', () => {
    const torch = ref('item', 'torch');
    expect(held(dagger, torch)).toEqual({ mainHand: { ref: dagger }, offHand: { ref: torch } });
    expect(held(greatsword, torch)).toEqual({ mainHand: { ref: torch } });
  });
  it('takes the place of what is worn where nothing is free', () => {
    expect(held(leather, chain)).toEqual({ chest: { ref: chain } });
  });
});
