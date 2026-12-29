import { describe, expect, it } from 'vitest';
import { counterEntry, playBack, touched, UndoLog, xpWithout, type UndoRecord } from '../undo';
import { emptyPlayState } from '../../../src/lib/play/state';

const record = (over: Partial<UndoRecord> = {}): UndoRecord => ({ campaign: 'abc', characterId: 'c1', settled: Promise.resolve(), ...over });

describe('taking back a character change (FB-16)', () => {
  it('keeps the changes per character and campaign, newest first', () => {
    const log = new UndoLog();
    const first = record({ proposal: { revision: 1, former: null } });
    const second = record({ proposal: { revision: 2, former: null } });
    log.add(first);
    log.add(second);
    log.add(record({ characterId: 'c2' }));
    expect(log.last('abc', 'c1')).toBe(second);
    log.drop(second);
    expect(log.last('abc', 'c1')).toBe(first);
    expect(log.last('other', 'c1')).toBeNull();
    log.clear();
    expect(log.last('abc', 'c1')).toBeNull();
    expect(touched(record())).toBe(false);
    expect(touched(first)).toBe(true);
  });

  it('brings Experience Points back without touching later awards', () => {
    expect(xpWithout({ from: 0, to: 111, done: true }, 111)).toBe(0);
    expect(xpWithout({ from: 0, to: 111, done: true }, 161)).toBe(50);
    expect(xpWithout({ from: 300, to: 100, done: true }, 150)).toBe(350);
    // The call was cancelled: written counts only when the new total stands
    expect(xpWithout({ from: 0, to: 111, done: false }, 111)).toBe(0);
    expect(xpWithout({ from: 0, to: 111, done: false }, 0)).toBeNull();
  });

  it('turns an inventory change around, line by line', () => {
    expect(counterEntry({ id: 'e1', coins: { 'srd:gp': 53 }, items: [{ ref: 'srd:item:torch', quantity: 2, condition: 'good' }, { name: 'Torn map', quantity: -1 }] })).toEqual({
      coins: { 'srd:gp': -53 },
      items: [{ ref: 'srd:item:torch', quantity: -2, condition: 'good' }, { name: 'Torn map', quantity: 1 }],
    });
  });

  it('restores play values only while nothing else changed them', () => {
    const before = { ...emptyPlayState(), damage: 2, spentUses: { rage: 1, wind: 1 } };
    const after = { ...before, damage: 7, spentUses: { rage: 2, wind: 1 } };
    const change = { before, after };
    expect(playBack(change, after)).toEqual({ patch: { damage: 2 }, merge: { spentUses: { rage: 1 } } });
    // The player's device has not taken the change over yet
    expect(playBack(change, before)).not.toBeNull();
    // Other values may move on
    expect(playBack(change, { ...after, spentUses: { rage: 2, wind: 0 } })).not.toBeNull();
    expect(playBack(change, { ...after, damage: 9 })).toBeNull();
    expect(playBack(change, { ...after, spentUses: { rage: 0, wind: 1 } })).toBeNull();
  });
});
