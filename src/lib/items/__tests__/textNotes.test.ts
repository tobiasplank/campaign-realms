import { describe, expect, it } from 'vitest';
import { INVENTORY_LIMITS, type ItemChange } from '../../campaign/inventory';
import { isLeft, preparedFor, textHistory, textLineOf, withLeft, withPrepared } from '../textNoteLines';
import { EMPTY_TEXT_NOTES, parseTextItemNotes, TEXT_LINE_NAME_MAX } from '../textNotes';

const HERO = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const PARTY = 'party:01a24f67-bae7-77a8-bb61-c224b3b185c1';
const KEY = { name: 'Rusty  Key', quantity: 1, text: 'Old.' };
const TWIN = { name: 'Rusty key', quantity: 1, text: 'Another one.' };
const REF = 'srd:item:dagger';
const none = textHistory([]);
const line = (item: ItemChange & { name: string }) => textLineOf(item);

describe('notes about text items', () => {
  it('takes names as long as the ledger does', () => {
    expect(TEXT_LINE_NAME_MAX).toBe(INVENTORY_LIMITS.name);
  });

  it('keeps what is behind an item apart from one of the same name', () => {
    const notes = withPrepared(EMPTY_TEXT_NOTES, line(KEY), REF, none);
    expect(preparedFor(notes, line({ ...KEY, name: 'rusty key' }), none)).toBe(REF);
    expect(preparedFor(notes, line(TWIN), none)).toBeNull();
    expect(withPrepared(notes, line(KEY), null, none).prepared).toEqual([]);
    expect(withPrepared(notes, line(KEY), 'srd:item:torch', none).prepared).toHaveLength(1);
  });

  it('follows the item when its player renames it or changes the text', () => {
    const edit = (from: ItemChange & { name: string }, to: ItemChange & { name: string }) => ({ kind: 'text', items: [{ ...from, quantity: -1 }, to] });
    const renamed = { name: 'Mill key', quantity: 1, text: 'Old.' };
    const again = { name: 'Mill key', quantity: 1, text: 'Old, with a wheel on it.' };
    const history = textHistory([edit(KEY, renamed), edit(renamed, again), edit(again, renamed)]);
    const notes = withPrepared(EMPTY_TEXT_NOTES, line(KEY), REF, none);
    expect(preparedFor(notes, line(again), history)).toBe(REF);
    expect(withPrepared(notes, line(again), 'srd:item:torch', history).prepared).toEqual([{ ...line(again), ref: 'srd:item:torch' }]);
  });

  it('remembers what was left for each holder', () => {
    const notes = withLeft(EMPTY_TEXT_NOTES, HERO, line(KEY), true, none);
    expect(isLeft(notes, HERO, line(KEY), none)).toBe(true);
    expect(isLeft(notes, PARTY, line(KEY), none)).toBe(false);
    expect(withLeft(notes, HERO, line(KEY), false, none).left).toEqual([]);
  });

  it('reads back what it writes and refuses everything else', () => {
    const notes = withLeft(withPrepared(EMPTY_TEXT_NOTES, line(KEY), REF, none), PARTY, line(TWIN), true, none);
    expect(parseTextItemNotes(JSON.parse(JSON.stringify(notes)))).toEqual(notes);
    expect(parseTextItemNotes({ ...notes, extra: 1 })).toBeNull();
    expect(parseTextItemNotes({ ...notes, v: 2 })).toBeNull();
    expect(parseTextItemNotes({ ...notes, prepared: [{ name: 'x', ref: 'nope' }] })).toBeNull();
    expect(parseTextItemNotes({ ...notes, prepared: [{ name: 'x', ref: REF, mark: 'zz' }] })).toBeNull();
    expect(parseTextItemNotes({ ...notes, left: [{ name: 'x', holder: 'someone' }] })).toBeNull();
    expect(parseTextItemNotes({ ...notes, left: Array.from({ length: 501 }, () => notes.left[0]) })).toBeNull();
  });
});
