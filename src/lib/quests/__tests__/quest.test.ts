import { describe, expect, it } from 'vitest';
import { categoryOfOne, deadlinePassed, questVeil, showsVeil, parseQuestVeil, questEnding, reopenedStatus, shownStatus, daysLeft, hasReward, parseQuest, parseReward, sumRewards, parseQuestSecret, questLogStatus, type QuestPayload } from '../quest';
import { questBoard, rewardCharacters, type OpenQuest } from '..';

const A = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const B = '01a240e4-26d7-79b3-b850-bfdd13a7bc2e';
const C = '01a240e4-26d7-79b3-b850-bfdd13a7bc3f';

const quest = (change: Partial<QuestPayload> = {}): QuestPayload => ({
  v: 1,
  title: 'Rats in the cellar',
  summary: 'The innkeeper needs help.',
  text: '',
  status: 'offered',
  origin: { worldId: A, text: '' },
  contractors: { parties: [B], characters: [] },
  involved: [{ ref: `world:${C}`, name: '', role: 'rival' }],
  objectives: [{ id: C, text: 'Find the nest', state: 'open' }],
  reward: { xp: 100, coins: { 'srd:gp': 5 }, items: [{ ref: 'srd:item:dagger', quantity: 1, condition: 'good' }], text: '' },
  deadline: { year: 1, month: 0, day: 10 },
  ...change,
});

describe('parseQuest', () => {
  it('accepts a full quest and round-trips', () => {
    expect(parseQuest(quest())).toEqual(quest());
    expect(parseQuest({ ...quest(), ai: true })).toEqual({ ...quest(), ai: 'generated' });
    expect(parseQuest({ ...quest(), ai: false })).toBeNull();
    expect(parseQuest(JSON.parse(JSON.stringify(quest({ audience: `p:${B}` }))))).toEqual(quest({ audience: `p:${B}` }));
  });

  it('rejects unknown keys, statuses and bad references', () => {
    expect(parseQuest({ ...quest(), extra: 1 })).toBeNull();
    expect(parseQuest(quest({ status: 'won' as QuestPayload['status'] }))).toBeNull();
    expect(parseQuest(quest({ title: '  ' }))).toBeNull();
    expect(parseQuest(quest({ involved: [{ ref: 'campaign:x', name: '', role: 'support' }] }))).toBeNull();
    expect(parseQuest(quest({ reward: { xp: -1, coins: {}, items: [], text: '' } }))).toBeNull();
    expect(parseQuest(quest({ reward: { xp: 0, coins: {}, items: [{ ref: 'dagger', quantity: 1 }], text: '' } }))).toBeNull();
    expect(parseQuest(quest({ audience: 'everyone' }))).toBeNull();
    expect(parseQuest(quest({ objectives: [{ id: C, text: 'a', state: 'open' }, { id: C, text: 'b', state: 'open' }] }))).toBeNull();
  });

  it('drops empty coin amounts', () => {
    expect(parseQuest(quest({ reward: { xp: 0, coins: { 'srd:gp': 0, 'srd:sp': 3 }, items: [], text: '' } }))?.reward.coins).toEqual({ 'srd:sp': 3 });
  });
});

describe('parseReward', () => {
  it('reads coins of any campaign currency and old standard coin ids', () => {
    expect(parseReward({ xp: 0, coins: { 'elven:crown': 2, 'srd:gp': 1 }, items: [], text: '' })?.coins).toEqual({ 'elven:crown': 2, 'srd:gp': 1 });
    expect(parseReward({ xp: 0, coins: { gp: 5, sp: 0 }, items: [], text: '' })?.coins).toEqual({ 'srd:gp': 5 });
    expect(parseReward({ xp: 0, coins: { gp: 5, 'srd:gp': 2 }, items: [], text: '' })?.coins).toEqual({ 'srd:gp': 7 });
    expect(parseReward({ xp: 0, coins: { 'Elven:Crown': 2 }, items: [], text: '' })).toBeNull();
    expect(parseReward({ xp: 0, coins: { 'a:b:c': 2 }, items: [], text: '' })).toBeNull();
  });

  it('keeps a per-person reward and rejects other shares', () => {
    expect(parseReward({ xp: 50, coins: {}, items: [], text: '', share: 'each' })?.share).toBe('each');
    expect(parseReward({ xp: 50, coins: {}, items: [], text: '' })).toEqual({ xp: 50, coins: {}, items: [], text: '' });
    expect(parseReward({ xp: 50, coins: {}, items: [], text: '', share: 'total' })).toBeNull();
    expect(parseReward({ xp: 50, coins: {}, items: [], text: '', share: 'all' })).toBeNull();
  });
});

describe('sumRewards', () => {
  const each = { xp: 100, coins: { 'srd:gp': 10 }, items: [{ ref: 'srd:item:dagger', quantity: 1 }], text: '', share: 'each' as const };
  const shared = { xp: 60, coins: { 'srd:gp': 30 }, items: [], text: '' };

  it('stays per person when every part is per person', () => {
    expect(sumRewards([each, each], 3)).toEqual({ xp: 200, coins: { 'srd:gp': 20 }, items: [{ ref: 'srd:item:dagger', quantity: 2 }], text: '', share: 'each' });
  });

  it('counts per-person parts once per recipient when parts are mixed', () => {
    expect(sumRewards([each, shared], 3)).toEqual({ xp: 360, coins: { 'srd:gp': 60 }, items: [{ ref: 'srd:item:dagger', quantity: 3 }], text: '' });
  });
});

describe('parseQuestSecret', () => {
  it('keeps notes and hidden objectives', () => {
    const secret = { v: 1, questId: A, notes: 'The innkeeper lies.', objectives: [{ id: B, text: 'Expose him', state: 'open' }] };
    expect(parseQuestSecret(secret)).toEqual(secret);
    expect(parseQuestSecret({ ...secret, questId: 'x' })).toBeNull();
  });
});

describe('helpers', () => {
  it('logs status changes except drafts', () => {
    expect(questLogStatus(null, 'draft')).toBeNull();
    expect(questLogStatus('draft', 'offered')).toBe('offered');
    expect(questLogStatus('offered', 'active')).toBe('accepted');
    expect(questLogStatus('active', 'active')).toBeNull();
    expect(questLogStatus('active', 'completed')).toBe('completed');
  });

  it('knows whether there is something to distribute', () => {
    expect(hasReward(quest().reward)).toBe(true);
    expect(hasReward({ xp: 0, coins: {}, items: [], text: 'A title' })).toBe(false);
  });

  it('counts days to the deadline', () => {
    const calendar = { months: [{ name: 'One', days: 30 }, { name: 'Two', days: 30 }] };
    expect(daysLeft(calendar, { year: 1, month: 0, day: 5 }, { year: 1, month: 0, day: 10 })).toBe(5);
    expect(daysLeft(calendar, { year: 1, month: 1, day: 1 }, { year: 1, month: 0, day: 30 })).toBe(-1);
    expect(daysLeft(null, { year: 1, month: 0, day: 5 }, { year: 1, month: 0, day: 10 })).toBeNull();
  });

  it('pays direct contractors and active party members', () => {
    const memberships = [
      { partyId: B, characterId: 'c1', status: 'active' },
      { partyId: B, characterId: 'c2', status: 'requested' },
      { partyId: C, characterId: 'c3', status: 'active' },
    ];
    expect(rewardCharacters(quest({ contractors: { parties: [B], characters: ['c4'] } }), memberships).sort()).toEqual(['c1', 'c4']);
  });

  it('puts offered quests of a place and the places inside on its board', () => {
    const open = (id: string, payload: QuestPayload) => ({ id, payload }) as OpenQuest;
    const quests = [open('1', quest()), open('2', quest({ origin: { worldId: C, text: '' } })), open('3', quest({ status: 'active' })), open('4', quest({ origin: { worldId: null, text: 'x' } }))];
    expect(questBoard(quests, A).map((entry) => entry.id)).toEqual(['1']);
    expect(questBoard(quests, A, new Set([C])).map((entry) => entry.id)).toEqual(['1', '2']);
  });
});

describe('how a quest ends', () => {
  const calendar = { months: [{ name: 'One', days: 30 }, { name: 'Two', days: 30 }], current: { year: 1, month: 0, day: 11 } };

  it('knows three endings', () => {
    expect((['draft', 'offered', 'active', 'completed', 'failed', 'abandoned'] as const).map(questEnding)).toEqual([null, null, null, 'completed', 'failed', 'abandoned']);
    expect(questLogStatus('active', 'failed')).toBe('failed');
  });

  it('reads the two endings of before as the closest ones, with their sentence', () => {
    expect(parseQuest({ ...quest(), status: 'void', endNote: 'The client withdrew.' })).toMatchObject({ status: 'abandoned', endNote: 'The client withdrew.' });
    expect(parseQuest({ ...quest(), status: 'expired', endNote: ' The village helped itself. ' })).toMatchObject({ status: 'failed', endNote: 'The village helped itself.' });
    expect(parseQuest({ ...quest(), status: 'lost' })).toBeNull();
  });

  it('keeps one sentence of the DM and rejects a too long one', () => {
    expect(parseQuest(quest({ status: 'abandoned', endNote: '' }))).not.toHaveProperty('endNote');
    expect(parseQuest(quest({ status: 'abandoned', endNote: 'x'.repeat(301) }))).toBeNull();
    expect(parseQuest({ ...quest(), endNote: 1 })).toBeNull();
  });

  it('asks about a passed deadline only while the quest is open and until it is ignored', () => {
    const open = quest({ status: 'active' });
    expect(deadlinePassed(open, null, calendar)).toBe(true);
    expect(deadlinePassed(open, null, { ...calendar, current: { year: 1, month: 0, day: 10 } })).toBe(false);
    expect(deadlinePassed(open, { ignoredDeadline: { year: 1, month: 0, day: 10 } }, calendar)).toBe(false);
    expect(deadlinePassed(open, { ignoredDeadline: { year: 1, month: 0, day: 9 } }, calendar)).toBe(true);
    expect(deadlinePassed(quest({ status: 'completed' }), null, calendar)).toBe(false);
    expect(deadlinePassed(quest({ status: 'draft' }), null, calendar)).toBe(false);
    expect(deadlinePassed(quest({ deadline: null }), null, calendar)).toBe(false);
    expect(deadlinePassed(open, null, null)).toBe(false);
  });

  it('shows an accepted quest as running before a DM role has stored it', () => {
    expect([shownStatus('offered', true), shownStatus('offered', false), shownStatus('completed', true)]).toEqual(['active', 'offered', 'completed']);
  });

  it('reopens accepted quests as running', () => {
    expect([reopenedStatus(true), reopenedStatus(false)]).toEqual(['active', 'offered']);
  });

  it('keeps the veil of an ended quest, but brings none back that was taken down with it', () => {
    const before = { status: 'failed', veil: true, row: false } as const;
    expect(showsVeil('failed', before)).toBe(false);
    expect(showsVeil('failed', { ...before, row: true })).toBe(true);
    expect(showsVeil('failed', { ...before, status: 'active' })).toBe(true);
    expect(showsVeil('failed', { ...before, veil: false })).toBe(true);
    expect(showsVeil('offered', before)).toBe(true);
    expect(showsVeil('completed', null)).toBe(true);
  });

  it('tells members outside the audience the hint, and the title only where the editor said so', () => {
    const secretive = quest({ title: 'The silent mill', summary: 'Nobody has seen the miller', paper: 'charter' });
    const old = questVeil(A, secretive, { hint: 'The mill' });
    expect(old).toEqual({ v: 1, questId: A, category: 'main', kind: 'party', hint: 'The mill', paper: 'charter' });
    expect(questVeil(A, secretive, { hint: '', titled: true })).toEqual({ ...old, hint: '', title: 'The silent mill' });
    expect(parseQuestVeil(old)).toEqual(old);
    expect(parseQuestVeil({ ...old, title: 'The silent mill' })?.title).toBe('The silent mill');
    expect([parseQuestVeil({ ...old, title: ' ' }), parseQuestVeil({ ...old, title: 1 }), parseQuestVeil({ ...old, summary: 'x' })]).toEqual([null, null, null]);
    expect(parseQuest({ ...quest(), veil: { hint: '', titled: true } })?.veil).toEqual({ hint: '', titled: true });
    expect(parseQuest({ ...quest(), veil: { hint: '', titled: false } })).toBeNull();
  });

  it('reads the ignored deadline and the charter of a veil, nothing else', () => {
    const secret = { v: 1, questId: A, notes: '', objectives: [] };
    expect(parseQuestSecret({ ...secret, ignoredDeadline: { year: 1, month: 0, day: 10 } })?.ignoredDeadline).toEqual({ year: 1, month: 0, day: 10 });
    expect(parseQuestSecret({ ...secret, ignoredDeadline: null })).toBeNull();
    const veil = { v: 1, questId: A, category: 'main', kind: 'party', hint: '' };
    expect(parseQuestVeil({ ...veil, paper: 'charter' })).toEqual({ ...veil, paper: 'charter' });
    expect(parseQuestVeil({ ...veil, paper: 'letter' })).toBeNull();
  });
});

describe('categoryOfOne', () => {
  const texts = { categories: { main: 'Main quests', side: 'Side quests' }, page: { categories: { main: 'Main quest', side: 'Side quest' } } };
  it('names one quest in the singular and leaves own names alone', () => {
    expect(categoryOfOne('Main quests', texts)).toBe('Main quest');
    expect(categoryOfOne('Side quests', texts)).toBe('Side quest');
    expect(categoryOfOne('Harbour business', texts)).toBe('Harbour business');
  });
});
