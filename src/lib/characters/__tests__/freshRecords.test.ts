import { describe, expect, it } from 'vitest';
import { fresher, freshRecords, outdated } from '../freshRecords';

const record = (id: string, sheet: number, patch: object = {}) => ({ id, keyVersion: 1, campaignId: 'campaign', rekeyRequired: false, sections: { card: { envelope: { revision: 1 } }, sheet: { envelope: { revision: sheet } } }, ...patch });

describe('characters of an open page', () => {
  it('takes a new sheet, never an older one', () => {
    const held = record('a', 2);
    const newer = record('a', 3);
    expect(fresher(held, newer)).toBe(newer);
    expect(fresher(held, record('a', 2))).toBe(held);
    expect(fresher(held, record('a', 1))).toBe(held);
    expect(fresher(held, null)).toBe(held);
  });

  it('counts a story written for the first time', () => {
    const newer = record('a', 2);
    const withStory = { ...newer, sections: { ...newer.sections, story: { envelope: { revision: 1 } } } };
    expect(fresher(newer, withStory)).toBe(withStory);
  });

  it('keeps what it has when only loading the page helps', () => {
    const held = record('a', 2);
    for (const patch of [{ keyVersion: 2 }, { campaignId: null }, { rekeyRequired: true }]) expect(fresher(held, record('a', 3, patch))).toBe(held);
  });

  it('keeps the list itself while nothing changed, and characters it does not know out of it', () => {
    const held = [record('a', 1), record('b', 1)];
    expect(freshRecords(held, [record('a', 1), record('b', 1), record('c', 1)])).toBe(held);
    const newer = record('b', 2);
    expect(freshRecords(held, [newer])).toEqual([held[0], newer]);
    expect(freshRecords(held, [newer])[0]).toBe(held[0]);
  });

  it('adds a character that joins, and keeps one that left', () => {
    const held = [record('a', 1), record('b', 1)];
    const joining = record('c', 1);
    expect(freshRecords(held, [record('a', 1), joining, record('d', 1)], ({ id }) => id === 'c')).toEqual([...held, joining]);
  });

  it('asks for the characters only when one is new, finished or changed', () => {
    const held = [record('a', 2)];
    const row = { id: 'a', status: 'complete' as const, keyVersion: 1, card: 1, sheet: 2, state: 9 };
    expect(outdated(held, [row])).toBe(false);
    expect(outdated(held, [])).toBe(false);
    expect(outdated(held, [{ ...row, sheet: 3 }])).toBe(true);
    expect(outdated(held, [{ ...row, card: 2 }])).toBe(true);
    // Under other keys only loading the page helps
    expect(outdated(held, [{ ...row, sheet: 3, keyVersion: 2 }])).toBe(false);
    expect(outdated(held, [row, { ...row, id: 'b', status: 'draft' }])).toBe(false);
    expect(outdated(held, [row, { ...row, id: 'b' }])).toBe(true);
  });
});
