import { describe, expect, it } from 'vitest';
import { textMark, type InventoryChange, type ItemChange } from '../inventory';
import type { OpenedEntry } from '../inventoryStore';
import { spentPictures } from '../textPictures';

const USER = '01a24f67-0000-7000-8000-0000000000aa';
const DM = '01a24f67-0000-7000-8000-0000000000bb';
const HERO = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const OTHER = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const NOW = Date.parse('2026-12-24T12:00:00Z');

const picture = (user: string, nr: number) => ({ path: `${user}/01a25000-0000-7000-8000-00000000000${nr}.bin`, key: `${'A'.repeat(43)}=`, width: 10, height: 10 });
const key = { name: 'Key', quantity: 1, text: 'Rusty.', image: picture(USER, 1) };
const gone = (item: ItemChange): ItemChange => ({ name: 'name' in item ? item.name : '', quantity: -item.quantity, mark: textMark(item) });

let nr = 0;
const entry = (kind: InventoryChange['kind'], items: ItemChange[], minutesAgo: number, author = USER, extra: Partial<InventoryChange> = {}): OpenedEntry => {
  nr += 1;
  const id = `01a25000-0000-7000-8000-${String(nr).padStart(12, '0')}`;
  return {
    entry: { id, characterId: HERO, partyId: null, authorId: author, status: 'applied', createdAt: new Date(NOW - minutesAgo * 60_000).toISOString() } as OpenedEntry['entry'],
    change: { v: 2, id, characterId: HERO, coins: {}, items, reason: '', kind, ...extra } as InventoryChange,
  };
};
const spent = (...entries: OpenedEntry[]) => spentPictures(entries, entries.map(({ change }) => ({ ...change, strict: true as const })), HERO, USER, NOW);

describe('spentPictures', () => {
  it('names the picture of an item thrown away, once it can no longer be taken back', () => {
    expect(spent(entry('text', [key], 90), entry('use', [gone(key)], 30))).toEqual([key.image.path]);
    expect(spent(entry('text', [key], 90), entry('use', [gone(key)], 14))).toEqual([]);
    expect(spent(entry('text', [key], 90))).toEqual([]);
  });

  it('keeps a picture that stays while the text changes, and frees a replaced one', () => {
    expect(spent(entry('text', [key], 90), entry('text', [gone(key), { ...key, text: 'Shiny.' }], 60))).toEqual([]);
    expect(spent(entry('text', [key], 90), entry('text', [gone(key), { ...key, image: picture(USER, 2) }], 60))).toEqual([key.image.path]);
  });

  it('keeps pictures someone else may hold, and pictures of others', () => {
    const offer = { transfer: { [HERO]: { coins: {}, items: [gone(key)] }, [OTHER]: { coins: {}, items: [{ name: 'Key', quantity: 1, mark: textMark(key) }] } } };
    expect(spent(entry('text', [{ ...key, quantity: 2 }], 90), entry('trade', [gone(key)], 80, USER, offer), entry('use', [gone(key)], 60))).toEqual([]);
    const foreign = { ...key, image: picture(DM, 3) };
    expect(spent(entry('text', [foreign], 90), entry('use', [gone(foreign)], 60))).toEqual([]);
  });

  it('keeps the picture of an item a DM role exchanged, so it can be taken back', () => {
    expect(spent(entry('text', [key], 90), entry('replace', [gone(key), { ref: 'srd:item:dagger', quantity: 1 }], 60, DM))).toEqual([]);
  });

  it('keeps a picture that came from another sheet of the member, after the text was changed here', () => {
    // Two keys, one given to an own second character: this sheet only sees the gift, the changed text and the loss
    const gift = { transfer: { [OTHER]: { coins: {}, items: [gone(key)] }, [HERO]: { coins: {}, items: [{ name: 'Key', quantity: 1, mark: textMark(key) }] } } };
    const changed = { ...key, text: 'Shiny.' };
    expect(spent(entry('trade', [key], 90, USER, gift), entry('text', [gone(key), changed], 80), entry('use', [gone(changed)], 60))).toEqual([]);
    // The same for one taken from a storage
    expect(spent(entry('withdrawal', [key], 90), entry('text', [gone(key), changed], 80), entry('use', [gone(changed)], 60))).toEqual([]);
  });

  it('does not take an entry that never counted for a loss', () => {
    expect(spent(entry('text', [key], 90), entry('use', [{ ...gone(key), quantity: -5 }], 60))).toEqual([]);
  });
});
