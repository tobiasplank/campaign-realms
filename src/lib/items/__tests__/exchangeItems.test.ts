import { describe, expect, it } from 'vitest';
import { closedState, exchangeItems, suggestCandidates } from '../exchangeItems';
import { parseWaitingTextItem } from '../textItemHandoff';
import { suggestItems } from '../suggest';

const ITEM = (nr: number) => `01a24f67-bae7-77a8-bb61-c224b3b185${String(nr).padStart(2, '0')}`;
const row = (nr: number, visibility: string, name: string) => ({
  id: ITEM(nr),
  kind: 'item',
  visibility,
  recipients: [],
  payload: { v: 1, name: { de: name }, description: { de: '' }, lineageId: ITEM(nr), data: { cost: 10, weight: 2 } },
});
const context = (rows: ReturnType<typeof row>[], characterOptions: Record<string, unknown> = {}) =>
  ({ library: { entries: rows, ruleset: { manifest: { v: 1, excluded: [], overrides: {}, characterOptions } } }, revisions: new Map(rows.map((entry) => [entry.id, 3])) }) as unknown as Parameters<typeof exchangeItems>[1];
const ref = (nr: number) => `campaign:${ITEM(nr)}@3`;

describe('items to exchange for', () => {
  const items = exchangeItems([], context([row(1, 'party', 'Kompass'), row(2, 'gm', 'Schlüssel der Mühle'), row(3, 'party', 'Laterne')], { [ITEM(1)]: { scope: 'all' } }));

  it('offers every item of the campaign and says which players don’t know yet', () => {
    expect(items.content.list('item').map((entry) => entry.ref).sort()).toEqual([ref(1), ref(2), ref(3)]);
    expect([1, 2, 3].map((nr) => closedState(items, ref(nr)))).toEqual([null, 'secret', 'locked']);
    expect(closedState(items, 'srd:item:dagger')).toBeNull();
  });

  it('suggests one nobody carries', () => {
    const candidates = suggestCandidates(items, new Set([ref(1), ref(3)]));
    expect(candidates.filter((candidate) => candidate.unused).map((candidate) => candidate.ref)).toEqual([ref(2)]);
    expect(suggestItems({ name: 'Rostiger Schlüssel' }, candidates)[0]).toEqual({ ref: ref(2), reason: { kind: 'matches', word: 'Schlüssel' } });
  });
});

describe('the text item waiting in the tab', () => {
  const held = { holder: ITEM(1), name: 'Rusty key', mark: '' };
  it('is read back only in its own shape', () => {
    expect(parseWaitingTextItem({ mode: 'prepare', held: [held] })).toEqual({ mode: 'prepare', held: [held] });
    expect(parseWaitingTextItem({ mode: 'replace', held: [{ ...held, holder: `party:${ITEM(1)}` }] })).not.toBeNull();
    for (const wrong of [null, { mode: 'other', held: [] }, { mode: 'replace' }, { mode: 'replace', held: [{ ...held, extra: 1 }] }, { mode: 'replace', held: [{ ...held, holder: 'x' }] }, { mode: 'replace', held: [{ ...held, mark: 'zz' }] }]) expect(parseWaitingTextItem(wrong)).toBeNull();
  });
});
