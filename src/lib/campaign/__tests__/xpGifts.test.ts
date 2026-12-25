/**
 * XP gifts of homebrew grants (phase M6): which content holds them and
 * which a DM browser still books. Invented entries only.
 */
import { describe, expect, it } from 'vitest';
import { addXpGift, emptyLedger } from '../advancements';
import type { CharacterBase } from '../startingEquipment';
import { dueXpGifts, holdsXpGift } from '../xpGifts';

const HERO = '01a25200-0000-7000-8000-00000000000a';
const base = (gifts: CharacterBase['gifts']): CharacterBase => ({ equipment: { items: [], coins: 0 }, gifts, level: 3, incomplete: false });
const owed = (level: number, xp: number) => ({ key: 'feat.test-tome.gift.gift', level, name: { en: 'Test tome' }, coins: {}, items: [], xp });

describe('holdsXpGift', () => {
  it('finds gift grants with XP at any depth', () => {
    expect(holdsXpGift({ data: { benefits: [{ grants: [{ type: 'gift', key: 'gift', name: { en: 'x' }, xp: 10 }] }] } })).toBe(true);
    expect(holdsXpGift({ data: { traits: [{ options: [{ grants: [{ type: 'gift', key: 'gift', name: { en: 'x' }, coins: { 'srd:gp': 1 } }] }] }] } })).toBe(false);
    expect(holdsXpGift({ data: { name: 'gift', xp: 10 } })).toBe(false);
  });
});

describe('dueXpGifts', () => {
  it('lists XP gifts of approved builds the ledger has not booked', () => {
    const bases = new Map([[HERO, base([owed(1, 20), owed(2, 20), owed(3, 0)])]]);
    const due = dueXpGifts(emptyLedger(), bases, 'en');
    expect(due.map((gift) => [gift.giftId, gift.amount])).toEqual([
      ['feat.test-tome.gift.gift@1', 20],
      ['feat.test-tome.gift.gift@2', 20],
    ]);
    expect(due[0]).toMatchObject({ reason: 'Test tome', startXp: 900 });
    const ledger = addXpGift(emptyLedger(), HERO, 'feat.test-tome.gift.gift@1', { id: HERO, at: '2026-12-16T10:00:00Z', by: HERO, kind: 'xp', characters: [HERO], amount: 20, reason: '' });
    expect(dueXpGifts(ledger, bases, 'en').map((gift) => gift.giftId)).toEqual(['feat.test-tome.gift.gift@2']);
  });

  it('books nothing while the sheet is not approved', () => {
    expect(dueXpGifts(emptyLedger(), new Map([[HERO, base(null)]]), 'en')).toEqual([]);
  });
});
