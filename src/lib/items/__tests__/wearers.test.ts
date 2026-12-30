import { describe, expect, it } from 'vitest';
import { parseContentData, type ItemData, type ItemWearers } from '../../srd/schema';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { fighterBuild, srd } from '../../rules/srd521/__tests__/fixtures';
import { createRulesContent } from '../../rules/srd521/content';
import { fitsWearers, mayEquip, wearerOf, type Wearer } from '../wearers';
import { wearersText, withNamedWearer } from '../wearerView';

const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const named = (ref: string, name: string) => ({ ref, name: { en: name, de: `${name} (de)` } });
const dwarf = named('srd:species:dwarf', 'Dwarf');
const goblin = named(`campaign:${id(1)}@2`, 'Goblin');
const fighter = named('srd:class:fighter', 'Fighter');
const keeper = named(`campaign:${id(2)}@1`, 'Ferry Keeper');
const someone: Wearer = { id: id(9), species: 'srd:species:dwarf', background: `campaign:${id(2)}@4`, classes: ['srd:class:wizard', 'srd:class:fighter'], size: 'medium' };
const texts = { named: 'certain characters', fields: { species: '{names} (species)', classes: '{names} (class)', backgrounds: '{names} (background)', sizes: '{names} (size)' } };
const sizes = { tiny: 'Tiny', small: 'Small', medium: 'Medium', large: 'Large', huge: 'Huge', gargantuan: 'Gargantuan' };

describe('who an item fits', () => {
  it('fits everyone without the field', () => {
    expect(fitsWearers(undefined, someone)).toBe(true);
    expect(mayEquip(null, someone)).toBe(true);
  });

  it('needs one match within a field and every field', () => {
    expect(fitsWearers({ species: [goblin, dwarf] }, someone)).toBe(true);
    expect(fitsWearers({ species: [goblin] }, someone)).toBe(false);
    expect(fitsWearers({ species: [dwarf], sizes: ['medium'] }, someone)).toBe(true);
    expect(fitsWearers({ species: [dwarf], sizes: ['small'] }, someone)).toBe(false);
  });

  it('takes any class of a multiclass character and older revisions of campaign entries', () => {
    expect(fitsWearers({ classes: [fighter] }, someone)).toBe(true);
    expect(fitsWearers({ backgrounds: [keeper] }, someone)).toBe(true);
  });

  it('never fits by a size nobody chose yet', () => {
    expect(fitsWearers({ sizes: ['small', 'medium'] }, { ...someone, size: null })).toBe(false);
  });

  it('lets named characters equip it whatever else is asked, and only them where nothing else is', () => {
    const item = (wearers: ItemWearers) => ({ data: { wearers } });
    expect(mayEquip(item({ species: [goblin], characters: [id(9)] }), someone)).toBe(true);
    expect(mayEquip(item({ characters: [id(9)] }), someone)).toBe(true);
    expect(mayEquip(item({ characters: [id(8)] }), someone)).toBe(false);
    expect(mayEquip(item({ characters: [id(9)] }), { ...someone, id: null })).toBe(false);
  });
});

describe('the exception', () => {
  it('adds and removes a character and keeps the other fields', () => {
    expect(withNamedWearer({ species: [goblin] }, id(9), true)).toEqual({ species: [goblin], characters: [id(9)] });
    expect(withNamedWearer({ species: [goblin], characters: [id(9)] }, id(9), false)).toEqual({ species: [goblin] });
    expect(withNamedWearer({ characters: [id(9)] }, id(9), true)).toBeNull();
  });

  it('never leaves an item without anyone, which would fit everyone', () => {
    expect(withNamedWearer({ characters: [id(9)] }, id(9), false)).toBeNull();
  });
});

describe('the words', () => {
  it('lists one field plainly and several under their names', () => {
    expect(wearersText({ species: [dwarf, goblin] }, texts, sizes, 'en')).toBe('Dwarf or Goblin');
    expect(wearersText({ species: [dwarf], classes: [fighter] }, texts, sizes, 'de')).toBe('Dwarf (de) (species) und Fighter (de) (class)');
    expect(wearersText({ sizes: ['small', 'medium'] }, texts, sizes, 'en')).toBe('Small or Medium (size)');
  });

  it('never names the characters', () => {
    expect(wearersText({ characters: [id(9)] }, texts, sizes, 'en')).toBe('certain characters');
    expect(wearersText({ species: [dwarf], characters: [id(9)] }, texts, sizes, 'en')).toBe('Dwarf');
  });
});

describe('the stored field', () => {
  const data = (wearers: unknown) => parseContentData('item', { use: { category: 'gear', slots: ['head'] }, wearers });
  it('accepts every field', () => {
    const wearers = { species: [dwarf], classes: [fighter], backgrounds: [keeper], sizes: ['small'], characters: [id(9)] };
    expect(data(wearers)?.wearers).toEqual(wearers);
  });
  it('rejects unknown keys, empty fields and anything that is no reference, size or id', () => {
    for (const wearers of [
      {},
      { species: [] },
      { species: [{ ref: 'dwarf', name: { en: 'Dwarf' } }] },
      { species: [{ ...dwarf, more: 1 }] },
      { species: [{ ref: dwarf.ref }] },
      { races: [dwarf] },
      { sizes: ['medium-ish'] },
      { characters: ['bram'] },
      { characters: [id(9), id(9)] },
      { species: Array.from({ length: 21 }, () => dwarf) },
      'dwarf',
    ])
      expect(data(wearers), JSON.stringify(wearers)).toBeNull();
  });
});

describe('Armor Class before the paper doll was used', () => {
  const armor = (wearers?: ItemWearers): ItemData => ({ armor: { training: 'heavy', baseArmorClass: 18, dexterity: 'none', stealthDisadvantage: true }, ...(wearers ? { wearers } : {}) });
  const acWith = (data: ItemData, worn = false, held = 4) => {
    const ref = `campaign:${id(5)}@4`;
    const content = createRulesContent([...srd.list('species'), ...srd.list('class'), ...srd.list('background'), ...srd.list('item'), ...srd.list('feat'), { ref, kind: 'item', name: { en: 'Ferry Mail' }, description: { en: '' }, data }]);
    return deriveCharacterSheet(fighterBuild(), content, { carried: [{ item: `campaign:${id(5)}@${held}`, quantity: 1 }], ...(worn ? { worn: { armor: { ref }, shield: null } } : {}) }).armorClass.armor;
  };
  it('never assumes armor that does not fit, but counts it once it is worn', () => {
    expect(acWith(armor())).not.toBeNull();
    expect(acWith(armor({ species: [goblin] }))).toBeNull();
    expect(acWith(armor({ species: [goblin] }), true)).not.toBeNull();
  });
  it('keeps armor on that the character had before the item was changed', () => {
    expect(acWith(armor({ species: [goblin] }), false, 2)).not.toBeNull();
    expect(acWith(armor({ species: [goblin] }), false, 4)).toBeNull();
  });
  it('builds the wearer from every class', () => {
    expect(wearerOf({ ...fighterBuild(), multiclass: [{ class: 'srd:class:wizard', level: 1 }] } as never, 'small', null).classes).toEqual(['srd:class:fighter', 'srd:class:wizard']);
  });
});
