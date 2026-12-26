import { describe, expect, it } from 'vitest';
import { defaultCurrencyBook, type Purse } from '../currency';
import { countingId, parseInventoryChange, textMark, toStoredChange, type InventoryChange, type ItemChange } from '../inventory';
import { countingChanges, holdingsOf, type ChangeDraft, type OpenedEntry } from '../inventoryStore';
import { answerDraft, answerIdOf, answerNotices, ANSWER_NOTICE_MS, askDraft, freeCoins, openItemRequests, paidCopper, paymentOf } from '../itemRequests';
import { undoIdOf, type TextItem } from '../textReplace';
import { answerProblem } from '../../items/requestBooking';
import { holderState, textBoard } from '../../items/textBoard';
import { EMPTY_TEXT_NOTES } from '../../items/textNotes';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const id = (nr: number) => `01a25000-0000-7000-8000-${String(nr).padStart(12, '0')}`;
const ROPE = 'srd:item:rope';
const TORCH = 'srd:item:torch';
const book = defaultCurrencyBook();
const rope: TextItem = { name: 'Long rope', quantity: 2, text: 'Bought in the harbour.' };
const NOW = Date.parse('2026-12-24T12:00:00Z');

const parse = (draft: object) => parseInventoryChange(JSON.parse(JSON.stringify({ v: 2, ...draft })));
type Status = 'applied' | 'pending' | 'declined' | 'withdrawn';
let clock = 0;
const entry = (draft: ChangeDraft, authorRole: 'dm' | 'owner', status: Status = 'applied', distributionId: string | null = null): OpenedEntry => {
  const change = parseInventoryChange(JSON.parse(JSON.stringify(toStoredChange({ v: 2, ...draft } as InventoryChange))));
  if (!change) throw new Error('rejected');
  clock += 1;
  return {
    entry: { id: `entry-${clock}`, characterId: draft.characterId ?? null, partyId: null, authorId: authorRole, authorRole, status, distributionId, createdAt: new Date(Date.parse('2026-12-24T10:00:00Z') + clock * 1000).toISOString() } as never,
    change,
  };
};
const writes = (item: TextItem) => entry({ id: id(1), characterId: BRAM, coins: {}, items: [item], reason: '', kind: 'text' }, 'owner');
const coins = (purse: Purse) => entry({ id: id(2), characterId: BRAM, coins: purse, items: [], reason: '' }, 'dm');
const ask = (status: Status = 'pending', item: TextItem | null = null, wish: { ref: string } | { name: string } = { ref: ROPE }) => entry(askDraft(id(10), BRAM, wish, 2, ' Skipped scene. ', item), 'owner', status, 'dist-1');
const held = (entries: OpenedEntry[]) => holdingsOf(entries, BRAM, book, undefined, null);
const state = { equipment: new Map(), book, conditions: null };

describe('requests for items (plan 06, phase 6)', () => {
  it('never count, whatever their status and whoever wrote them', () => {
    for (const status of ['pending', 'applied', 'declined', 'withdrawn'] as const) expect(held([ask(status)]).items).toEqual([]);
    const forged = { ...ask('applied'), entry: { ...ask('applied').entry, authorRole: 'dm' as const } };
    expect(held([forged]).items).toEqual([]);
  });

  it('are listed while they are open, with the message and the text item', () => {
    const [request, ...rest] = openItemRequests([ask('pending', rope), ask('declined'), entry({ id: id(11), characterId: MIRA, coins: {}, items: [{ ref: ROPE, quantity: 1 }], reason: '' }, 'dm', 'pending', 'dist-2')]);
    expect(rest).toEqual([]);
    expect(request).toMatchObject({ distributionId: 'dist-1', characterId: BRAM, id: id(10), wish: { ref: ROPE, quantity: 2 }, message: 'Skipped scene.', from: { name: 'Long rope', quantity: -2, mark: textMark(rope) } });
  });

  it('are read only in their own shape', () => {
    const base = { id: id(1), characterId: BRAM, coins: {}, items: [{ ref: ROPE, quantity: 1 }], reason: '', kind: 'ask' };
    expect(parse(base)).not.toBeNull();
    expect(parse({ ...base, items: [{ name: 'Lantern', quantity: 3 }] })).not.toBeNull();
    const wrong: object[] = [
      { coins: { 'srd:gp': 1 } },
      { items: [] },
      { items: [{ ref: ROPE, quantity: -1 }] },
      { items: [{ ref: ROPE, quantity: 1 }, { ref: TORCH, quantity: 1 }] },
      { items: [{ ref: ROPE, quantity: 1, condition: 'worn' }] },
      { items: [{ name: 'Lantern', quantity: 1, text: 'With oil' }] },
      { from: { ref: TORCH, quantity: -1 } },
      { from: { name: 'Long rope', quantity: -2 } },
      { from: { name: 'Long rope', quantity: 1 } },
      { request: id(2) },
      { characterId: undefined, partyId: BRAM },
      { kind: 'text', from: { name: 'Long rope', quantity: -1 }, items: [{ name: 'x', quantity: 1 }] },
    ];
    for (const change of wrong) expect(parse({ ...base, ...change }), JSON.stringify(change)).toBeNull();
  });
});

describe('answers to requests', () => {
  const [request] = openItemRequests([ask()]);
  const [fromText] = openItemRequests([ask('pending', rope)]);
  const give = (ref: string, quantity = 2): ItemChange => ({ ref, quantity });

  it('are read only in their own shape', () => {
    const base = { id: id(1), characterId: BRAM, coins: {}, items: [{ ref: ROPE, quantity: 1 }], reason: '', kind: 'answer', request: id(10) };
    expect(parse(base)).not.toBeNull();
    expect(parse({ ...base, items: [] })).not.toBeNull();
    expect(parse({ ...base, items: [{ name: 'Long rope', quantity: -2 }, { ref: ROPE, quantity: 3 }], coins: { 'srd:gp': -1 } })).not.toBeNull();
    const wrong: object[] = [
      { request: undefined },
      { request: 'x' },
      { items: [], coins: { 'srd:gp': -1 } },
      { items: [{ ref: TORCH, quantity: -1 }, { ref: ROPE, quantity: 1 }] },
      { items: [{ name: 'Long rope', quantity: -1 }] },
      { items: [{ ref: TORCH, quantity: 1 }, { ref: ROPE, quantity: 1 }] },
      { from: { name: 'Long rope', quantity: -1 } },
      { characterId: undefined, partyId: BRAM },
    ];
    for (const change of wrong) expect(parse({ ...base, ...change }), JSON.stringify(change)).toBeNull();
  });

  it('count once when two DM roles give at the same moment, whatever they give', () => {
    const entries = [ask('applied'), entry(answerDraft(request, give(ROPE), {}, ''), 'dm'), entry(answerDraft(request, give(TORCH), {}, ''), 'dm')];
    expect(held(entries).items).toEqual([{ ref: ROPE, quantity: 2 }]);
  });

  it('count from DM roles only', () => {
    expect(held([ask('applied'), entry(answerDraft(request, give(ROPE), {}, ''), 'owner')]).items).toEqual([]);
  });

  it('are answered although the player took the id of the answer before', () => {
    const request = openItemRequests([ask()])[0];
    const answer = answerDraft(request, { ref: ROPE, quantity: 2 }, {}, '');
    const squat = entry({ id: answer.id, characterId: BRAM, coins: {}, items: [{ name: 'Pebble', quantity: 1 }], reason: '', kind: 'text' }, 'owner');
    expect(held([squat, ask('applied'), entry(answer, 'dm')]).items).toEqual([{ name: 'Pebble', quantity: 1 }, { ref: ROPE, quantity: 2 }]);
  });

  it('have an id of their own per request, another one than an undo', () => {
    expect(answerIdOf(id(10))).toBe(answerIdOf(id(10)));
    expect(new Set([id(10), answerIdOf(id(10)), undoIdOf(id(10))]).size).toBe(3);
  });

  it('take the text item along, and count only while it and the coins are there', () => {
    const draft = answerDraft(fromText, give(ROPE), { 'srd:gp': -1 }, '');
    expect(held([writes(rope), coins({ 'srd:gp': 1 }), entry(draft, 'dm')])).toMatchObject({ items: [{ ref: ROPE, quantity: 2 }], coins: {} });
    const poor = [writes(rope), entry(draft, 'dm')];
    expect(held(poor).items).toEqual([rope]);
    expect([...holderState({ ...state, entries: poor }, BRAM).skipped]).toEqual([countingId(draft)]);
    expect(held([coins({ 'srd:gp': 1 }), entry(draft, 'dm')])).toMatchObject({ items: [], coins: { 'srd:gp': 1 } });
    expect(countingChanges(poor, BRAM, book, null).find((change) => change.kind === 'answer')).toMatchObject({ strict: true });
  });

  it('name what came of a text item in the overview, without an undo', () => {
    const board = textBoard({ ...state, entries: [writes(rope), ask('applied', rope), entry(answerDraft(fromText, give(ROPE), {}, ''), 'dm')], notes: EMPTY_TEXT_NOTES });
    expect(board.exchanges).toMatchObject([{ holder: BRAM, to: ROPE, from: { name: 'Long rope' }, answer: true, undoable: false }]);
    expect(board.held).toEqual([]);
  });

  it('are refused before anything is written when the request, the text item or the coins are gone', () => {
    const free = answerDraft(request, give(ROPE), {}, '');
    const paid = answerDraft(request, give(ROPE), { 'srd:gp': -2 }, '');
    const swap = answerDraft(fromText, give(ROPE), {}, '');
    expect(answerProblem(state, [ask()], request, free)).toBeNull();
    for (const status of ['applied', 'declined', 'withdrawn'] as const) expect(answerProblem(state, [ask(status)], request, free)).toBe('answered');
    expect(answerProblem(state, [coins({ 'srd:gp': 1 }), ask()], request, paid)).toBe('coins');
    expect(answerProblem(state, [coins({ 'srd:gp': 2 }), ask()], request, paid)).toBeNull();
    expect(answerProblem(state, [ask('pending', rope)], fromText, swap)).toBe('gone');
    expect(answerProblem(state, [writes(rope), ask('pending', rope)], fromText, swap)).toBeNull();
    // A no is always possible
    expect(answerProblem(state, [ask('pending', rope)], fromText, answerDraft(fromText, null, {}, 'No.'))).toBeNull();
  });

  it('take no coins an open offer holds, and give change', () => {
    const offer: ChangeDraft = {
      id: id(20), characterId: BRAM, coins: { 'srd:gp': -3 }, items: [], reason: '', kind: 'trade',
      transfer: { [BRAM]: { coins: { 'srd:gp': -3 }, items: [] }, [MIRA]: { coins: { 'srd:gp': 3 }, items: [] } },
    };
    const entries = [coins({ 'srd:gp': 5 }), entry(offer, 'owner', 'pending', 'dist-3')];
    const free = freeCoins(held(entries).coins, entries, BRAM);
    expect(free).toEqual({ 'srd:gp': 2 });
    expect(paymentOf(free, 300, book)).toBeNull();
    const payment = paymentOf(free, 150, book);
    expect(payment && paidCopper(payment, book)).toBe(150);
    expect(paymentOf({}, 0, book)).toEqual({});
  });

  it('tell the player what came, for two weeks', () => {
    const answered = (given: ItemChange | null, wish?: { ref: string } | { name: string }) => {
      const asked = ask('applied', null, wish);
      const [open] = openItemRequests([{ ...asked, entry: { ...asked.entry, status: 'pending' } }]);
      return [asked, entry(answerDraft(open, given, {}, 'Here.'), given ? 'dm' : 'dm')];
    };
    const outcome = (entries: OpenedEntry[]) => answerNotices(entries, BRAM, new Set(), NOW).map((notice) => notice.outcome);
    expect(outcome(answered(give(ROPE)))).toEqual(['given']);
    expect(outcome(answered(give(TORCH)))).toEqual(['other']);
    expect(outcome(answered(give(TORCH), { name: 'Light' }))).toEqual(['given']);
    expect(outcome(answered({ name: 'Rope', quantity: 1 }))).toEqual(['text']);
    expect(outcome(answered(null))).toEqual(['declined']);
    const entries = answered(give(ROPE));
    expect(answerNotices(entries, MIRA, new Set(), NOW)).toEqual([]);
    expect(answerNotices(entries, BRAM, new Set([`answer:${answerIdOf(id(10))}`]), NOW)).toEqual([]);
    expect(answerNotices(entries, BRAM, new Set(), NOW + ANSWER_NOTICE_MS)).toEqual([]);
  });
});
