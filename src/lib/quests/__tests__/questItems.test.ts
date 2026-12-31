/** Items of a quest: strict lines, what players may know, and counting (questItems.ts) */
import { describe, expect, it } from 'vitest';
import { countQuestItem, handOver, hiddenBecause, marksOf, mergeQuestItems, newQuestItem, parseQuestItems, parseQuestNeeds, questMarks, readyObjectives, shortOf, signsOf, splitQuestItems, suggestsHandOver, type QuestItem, type QuestItemEntry } from '../questItems';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [CROWN, TEETH] = [1, 2].map(id);
const crown = `campaign:${CROWN}@3`;
const teeth = `campaign:${TEETH}@1`;
const line = (n: number, ref: string, change: Partial<QuestItemEntry> = {}): QuestItemEntry => ({ ...newQuestItem(id(n), ref), ...change });
const known = new Map([[CROWN, 'party' as const], [TEETH, 'party' as const]]);
const goals = (open: number[] = [], hidden: number[] = []) => ({ open: new Set(open.map(id)), hidden: new Set(hidden.map(id)) });

describe('lines of a quest', () => {
  it('are read strictly', () => {
    const good = { id: id(10), ref: crown, use: 'bring', need: 5, objective: id(20), keep: true };
    expect(parseQuestItems([good])).toEqual([good]);
    for (const bad of [{ ...good, hidden: true }, { ...good, need: 0 }, { ...good, need: 1.5 }, { ...good, need: 10_001 }, { ...good, keep: false }, { ...good, use: 'clue' }, { ...good, ref: 'srd:spell:fire-bolt' }, { ...good, ref: `campaign:${CROWN}` }, { ...good, objective: 'x' }, { ...good, name: 'Crown' }, null]) expect(parseQuestItems([bad])).toBeNull();
    expect(parseQuestItems([good, good])).toBeNull();
    expect(parseQuestItems(Array.from({ length: 21 }, (_, n) => ({ ...good, id: id(n) })))).toBeNull();
    expect(parseQuestNeeds({ [id(10)]: 3 })).toEqual({ [id(10)]: 3 });
    for (const bad of [null, [], { x: 1 }, { [id(10)]: 0 }, { [id(10)]: '3' }]) expect(parseQuestNeeds(bad)).toBeNull();
  });

  it('warn only about items of the campaign when they are new', () => {
    expect(newQuestItem(id(1), crown).keep).toBe(false);
    expect(newQuestItem(id(1), 'srd:item:dagger').keep).toBe(false);
  });
});

describe('what players may know', () => {
  const visible = (n: string) => known.get(n);

  it('hides a line with its objective, or with an item they don\'t know', () => {
    expect(hiddenBecause(line(10, crown), goals([20]), undefined, visible)).toBeNull();
    expect(hiddenBecause(line(10, crown, { objective: id(20) }), goals([], [20]), undefined, visible)).toBe('objective');
    expect(hiddenBecause(line(10, crown), goals(), undefined, () => 'gm')).toBe('item');
    expect(hiddenBecause(line(10, crown), goals(), undefined, () => 'selected')).toBe('item');
    expect(hiddenBecause(line(10, 'srd:item:dagger'), goals(), undefined, () => undefined)).toBeNull();
  });

  it('hides an item nobody finds in a new line and leaves a stored one', () => {
    const stored: QuestItem[] = [{ id: id(10), ref: crown, use: 'bring' }];
    expect(hiddenBecause(line(10, crown), goals(), undefined, () => undefined)).toBe('item');
    expect(hiddenBecause(line(10, crown), goals(), stored, () => undefined)).toBeNull();
    expect(hiddenBecause(line(10, teeth), goals(), stored, () => undefined)).toBe('item');
  });

  it('comes apart and together without loss, and says no hidden line or number in the quest', () => {
    const entries = [line(10, crown, { objective: id(21), need: 7 }), line(11, teeth, { need: 5, secretNeed: true, objective: id(20) }), line(12, 'srd:item:torch', { need: 9, objective: id(21), secretNeed: true }), line(13, 'srd:item:rope', { need: 2, use: 'given' })];
    const { open, hidden } = splitQuestItems(entries, goals([20], [21]), undefined, visible);
    expect(open).toEqual([{ id: id(11), ref: teeth, use: 'bring', objective: id(20) }, { id: id(13), ref: 'srd:item:rope', use: 'given', need: 2 }]);
    expect(hidden.needs).toEqual({ [id(11)]: 5, [id(12)]: 9 });
    expect(mergeQuestItems(open, hidden)).toEqual(entries);
    // A reader without the secret row
    expect(mergeQuestItems(open, null).map(({ need }) => need)).toEqual([null, 2]);
    expect(splitQuestItems([], goals(), undefined, visible)).toEqual({ open: undefined, hidden: {} });
  });

  it('lets go of an objective that is gone, but reveals nothing with it', () => {
    const entry = line(10, crown, { objective: id(20) });
    expect(splitQuestItems([entry], goals(), [{ id: id(10), ref: crown, use: 'bring' }], visible).open?.[0]).not.toHaveProperty('objective');
    expect(hiddenBecause(entry, goals(), undefined, visible)).toBe('gone');
    expect(splitQuestItems([entry], goals(), undefined, visible)).toEqual({ open: undefined, hidden: { items: [{ id: id(10), ref: crown, use: 'bring', need: 1, objective: id(20) }] } });
  });

  it('believes the quest when both name a line', () => {
    const open: QuestItem[] = [{ id: id(10), ref: crown, use: 'bring', need: 4 }];
    expect(mergeQuestItems(open, { items: [{ ...open[0], need: 9 }], needs: { [id(10)]: 9, [id(99)]: 1 } })).toEqual([line(10, crown, { need: 4, keep: false })]);
  });
});

describe('counting', () => {
  const holders = [
    { holder: 'party:p', items: [{ ref: `campaign:${TEETH}@4`, quantity: 2, condition: 'worn' }, { ref: teeth, quantity: 1 }, { name: 'Wolf tooth', quantity: 9 }] },
    { holder: 'a', items: [{ ref: teeth, quantity: 3 }] },
    { holder: 'b', items: [{ ref: crown, quantity: 1 }] },
  ];

  it('takes every revision and condition, never a text item', () => {
    expect(countQuestItem({ ref: teeth, need: 6 }, holders)).toEqual({ total: 6, held: [{ holder: 'party:p', count: 3 }, { holder: 'a', count: 3 }], complete: true });
    expect(countQuestItem({ ref: teeth, need: 7 }, holders).complete).toBe(false);
    expect(countQuestItem({ ref: teeth, need: null }, holders).complete).toBe(false);
  });

  it('suggests an open objective once everything to bring is there', () => {
    const objectives = [{ id: id(20), state: 'open' }, { id: id(21), state: 'open' }, { id: id(22), state: 'done' }];
    const items = [line(10, teeth, { need: 5, objective: id(20) }), line(11, crown, { objective: id(20) }), line(12, teeth, { need: 50, objective: id(21) }), line(13, crown, { objective: id(22) })];
    expect(readyObjectives(objectives, items, holders)).toEqual([id(20)]);
    expect(readyObjectives(objectives, [line(10, crown, { use: 'given', objective: id(20) })], holders)).toEqual([]);
  });

  it('hands over no more than needed, piece by piece with its condition', () => {
    const teethLine = (need: number, reason = 'Quest') => ({ ref: teeth, need, reason });
    expect(handOver([teethLine(4)], holders)).toEqual([
      { holder: 'party:p', reason: 'Quest', items: [{ ref: `campaign:${TEETH}@4`, quantity: -2, condition: 'worn' }, { ref: teeth, quantity: -1 }] },
      { holder: 'a', reason: 'Quest', items: [{ ref: teeth, quantity: -1 }] },
    ]);
    // A second line about the same item takes what the first one left, under its own reason
    expect(handOver([teethLine(3), teethLine(100, 'Other')], holders)[1]).toMatchObject({ holder: 'a', reason: 'Other' });
    expect(handOver([teethLine(3), teethLine(100, 'Other')], holders).flatMap(({ items }) => items).reduce((sum, { quantity }) => sum - quantity, 0)).toBe(countQuestItem({ ref: teeth }, holders).total);
    expect(handOver([], holders)).toEqual([]);
    const loose = { use: 'bring' as const, objective: null };
    expect(suggestsHandOver(loose, 'completed', [])).toBe(true);
    expect(suggestsHandOver(loose, 'failed', [])).toBe(false);
    expect(suggestsHandOver({ ...loose, use: 'given' }, 'completed', [])).toBe(false);
    // An objective players don't see: nothing leaves them for it unless the DM says so
    expect(suggestsHandOver({ ...loose, objective: id(20) }, 'completed', [{ id: id(20) }])).toBe(true);
    expect(suggestsHandOver({ ...loose, objective: id(20) }, 'completed', [{ id: id(21) }])).toBe(false);
  });
});

describe('a protected item', () => {
  const bread = 'srd:item:rations';
  const quest = (n: number, items: Partial<QuestItem>[], status = 'active') => ({ id: id(n), payload: { title: `Quest ${n}`, status, items: items.map((item, at) => ({ id: id(100 + at), ref: bread, use: 'bring' as const, keep: true as const, ...item })) } });
  const of = (quests: ReturnType<typeof quest>[], ref = bread) => marksOf(questMarks(quests), { ref, quantity: 1 });

  it('is marked for running quests only, whatever the revision, and only when protected', () => {
    const held = `campaign:${CROWN}@9`;
    expect(of([quest(30, [{ ref: crown, need: 2 }]), quest(31, [{ ref: crown }], 'completed'), quest(32, [{ ref: crown }], 'draft'), quest(33, [{ ref: crown, keep: undefined }])], held)).toEqual([{ questId: id(30), title: 'Quest 30', use: 'bring', need: 2 }]);
    expect(of([quest(30, [{ ref: crown }])], teeth)).toEqual([]);
    expect(marksOf(questMarks([quest(30, [{}])]), { name: 'Bread', quantity: 1 })).toEqual([]);
    expect(of([quest(30, [{ need: 3 }])])).toHaveLength(1);
  });

  it('names each quest once, those that need it first', () => {
    const signs = signsOf(of([quest(30, [{ use: 'given' }]), quest(31, [{ use: 'given' }, { use: 'bring' }, { use: 'given' }])]));
    expect(signs).toEqual([{ questId: id(31), title: 'Quest 31', needed: true }, { questId: id(30), title: 'Quest 30', needed: false }]);
  });

  it('is asked about only when too few would stay', () => {
    const marks = of([quest(30, [{ need: 3 }])]);
    expect(shortOf(marks, 5)).toBeNull();
    expect(shortOf(marks, 3)).toBeNull();
    expect(shortOf(marks, 2)?.title).toBe('Quest 30');
    expect(shortOf([], 0)).toBeNull();
  });

  it('counts for all quests together', () => {
    const marks = of([quest(30, [{ need: 3 }]), quest(31, [{ need: 2 }])]);
    expect(shortOf(marks, 5)).toBeNull();
    expect(shortOf(marks, 4)?.title).toBe('Quest 31');
    expect(shortOf(marks, 2)?.title).toBe('Quest 30');
  });

  it('is always asked about while the number is unknown, or silence would tell it', () => {
    expect(shortOf(of([quest(30, [{}])]), 9999)?.title).toBe('Quest 30');
    expect(shortOf(of([quest(30, [{ need: 1 }]), quest(31, [{}])]), 9999)?.title).toBe('Quest 31');
  });
});
