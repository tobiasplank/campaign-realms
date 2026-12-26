import { describe, expect, it } from 'vitest';
import { applyInventoryChanges, changeAllowed, parseInventoryChange, toStoredChange, type InventoryChange, type ItemChange } from '../inventory';
import { countingChanges, type ChangeDraft, type OpenedEntry } from '../inventoryStore';
import { defaultCurrencyBook } from '../currency';
import { alsoHeld, exchangeOf, nameKey, replaceDraft, undoDraft, undoIdOf, type TextItem } from '../textReplace';

const HERO = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const PARTY = '01a24f67-bae7-77a8-bb61-c224b3b185c1';
const id = (nr: number) => `01a25000-0000-7000-8000-${String(nr).padStart(12, '0')}`;
const book = defaultCurrencyBook();
const REAL = 'srd:item:dagger';
const key: TextItem = { name: 'Rusty key', quantity: 2, text: 'Found under a plank.' };
const holder = { characterId: HERO };

const stored = (draft: ChangeDraft): InventoryChange => {
  const parsed = parseInventoryChange(JSON.parse(JSON.stringify(toStoredChange({ v: 2, ...draft } as InventoryChange))));
  if (!parsed) throw new Error('rejected');
  return parsed;
};
const entry = (draft: ChangeDraft, authorRole: 'dm' | 'owner' = 'dm'): OpenedEntry => ({
  entry: { id: draft.id, characterId: HERO, partyId: null, authorId: authorRole, authorRole, status: 'applied', distributionId: null } as never,
  change: stored(draft),
});
const written = entry({ id: id(1), ...holder, coins: {}, items: [key], reason: '', kind: 'text' }, 'owner');
const held = (...entries: OpenedEntry[]) => {
  const skipped = new Set<string>();
  const items = applyInventoryChanges({ items: [], coins: 0 }, countingChanges(entries, HERO, book, null), book, null, skipped).items;
  return { items, skipped: [...skipped] };
};

describe('exchanging a text item', () => {
  it('takes every piece and brings as many of the other item', () => {
    expect(held(written, entry(replaceDraft(id(2), holder, key, REAL)))).toEqual({ items: [{ ref: REAL, quantity: 2 }], skipped: [] });
  });

  it('counts once when two DM roles exchange it at the same time', () => {
    const result = held(written, entry(replaceDraft(id(2), holder, key, REAL)), entry(replaceDraft(id(3), holder, key, 'srd:item:torch')));
    expect(result).toEqual({ items: [{ ref: REAL, quantity: 2 }], skipped: [`replace:${id(3)}`] });
  });

  it('does nothing once the item was given away', () => {
    const away = entry({ id: id(2), ...holder, coins: {}, items: [{ ...key, quantity: -1 }], reason: '', kind: 'use' }, 'owner');
    expect(held(written, away, entry(replaceDraft(id(3), holder, key, REAL))).items).toEqual([{ ...key, quantity: 1 }]);
  });

  it('never touches an item of the same name with another text', () => {
    const other = entry({ id: id(2), ...holder, coins: {}, items: [{ name: 'Rusty key', quantity: 1, text: 'Another one.' }], reason: '', kind: 'text' }, 'owner');
    expect(held(written, other, entry(replaceDraft(id(3), holder, key, REAL))).items).toEqual([{ name: 'Rusty key', quantity: 1, text: 'Another one.' }, { ref: REAL, quantity: 2 }]);
  });

  it('gives the item back with its text, once', () => {
    const exchange = replaceDraft(id(2), holder, key, REAL);
    const back = undoDraft(exchange, key);
    expect(back.id).toBe(undoIdOf(id(2)));
    expect(back.id).not.toBe(id(2));
    const had = entry({ id: id(8), ...holder, coins: {}, items: [{ ref: REAL, quantity: 2 }], reason: '' });
    // Two DM roles take it back: the daggers held before stay
    expect(held(had, written, entry(exchange), entry(back), entry(back)).items).toEqual([{ ref: REAL, quantity: 2 }, key]);
  });

  it('is taken back later when the item was away at first', () => {
    const exchange = replaceDraft(id(2), holder, key, REAL);
    const back = undoDraft(exchange, key);
    const used = entry({ id: id(3), ...holder, coins: {}, items: [{ ref: REAL, quantity: -1 }], reason: '' });
    const again = entry({ id: id(4), ...holder, coins: {}, items: [{ ref: REAL, quantity: 1 }], reason: '' });
    expect(held(written, entry(exchange), used, entry(back))).toEqual({ items: [{ ref: REAL, quantity: 1 }], skipped: [`replace:${back.id}`] });
    expect(held(written, entry(exchange), used, entry(back), again, entry(back))).toEqual({ items: [key], skipped: [] });
  });

  it('is taken back although a member took the id before', () => {
    const exchange = replaceDraft(id(2), holder, key, REAL);
    const back = undoDraft(exchange, key);
    const squats: ChangeDraft[] = [
      { id: back.id, ...holder, coins: {}, items: [{ name: 'Pebble', quantity: 1 }], reason: '', kind: 'text' },
      // Never counts, because nothing of it is held
      { id: back.id, ...holder, coins: {}, items: [{ ref: 'srd:item:torch', quantity: -1 }], reason: '', kind: 'use' },
      { ...back },
    ];
    for (const squat of squats) {
      const taken = entry(squat, 'owner');
      expect(held(written, entry(exchange), taken, entry(back)).items).toContainEqual(key);
      expect(held(written, entry(exchange), taken, entry(back)).items).not.toContainEqual({ ref: REAL, quantity: 2 });
    }
  });

  it('is refused from members and in any other shape', () => {
    const change = stored(replaceDraft(id(2), holder, key, REAL));
    expect(changeAllowed(change, 'owner', book)).toBe(false);
    expect(changeAllowed(change, 'leader', book)).toBe(false);
    expect(held(written, entry(replaceDraft(id(2), holder, key, REAL), 'owner')).items).toEqual([key]);
    const shape = (items: ItemChange[], extra: object = {}) => parseInventoryChange({ ...change, items, ...extra });
    const [gone, came] = change.items;
    expect(shape([gone, came])).not.toBeNull();
    expect(shape([gone, { ...came, quantity: 3 }])).toBeNull();
    expect(shape([gone])).toBeNull();
    expect(shape([gone, came, { ref: 'srd:item:torch', quantity: 1 }])).toBeNull();
    expect(shape([{ ref: 'srd:item:torch', quantity: -2 }, came])).toBeNull();
    expect(shape([gone, came], { coins: { 'srd:gp': 1 } })).toBeNull();
    expect(shape([gone, came], { transfer: { [HERO]: { coins: {}, items: [came] } } })).toBeNull();
  });

  it('works in a party storage and names both sides', () => {
    const change = stored(replaceDraft(id(2), { partyId: PARTY }, key, REAL));
    expect(exchangeOf(change)).toMatchObject({ from: { name: 'Rusty key', quantity: -2 }, to: { ref: REAL, quantity: 2 } });
  });
});

describe('who else carries it', () => {
  it('compares names apart from case and spaces, never similar ones', () => {
    const one = { holder: HERO, item: key };
    const same = { holder: PARTY, item: { name: 'rusty  KEY ', quantity: 1 } };
    const twin = { holder: HERO, item: { name: 'Rusty key', quantity: 1 } };
    expect(alsoHeld([one, same, twin, { holder: PARTY, item: { name: 'Rusty keys', quantity: 1 } }], one)).toEqual([same, twin]);
    expect(nameKey('  Alter   Schlüssel')).toBe('alter schlüssel');
  });
});
