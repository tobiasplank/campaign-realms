import { describe, expect, it } from 'vitest';
import { DEFAULT_QUEST_SETTINGS, duePayments, emptyReward, isReleased, parseQuest, parseQuestSecret, parseQuestSettings, parseQuestVeil, questCategoryOf, sumRewards, type QuestPayload } from '../quest';
import { acceptanceApplied, acceptanceFits, acceptedPayload, questShare, questStorage, releaseShare, type QuestAcceptance } from '../index';
import { keptHints, parseTextFragment, resolveVeils, revealPassage, veilIdsOf, veilToken } from '../../textFragments/fragment';
import { splitMentions } from '../../mentions';

const A = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const B = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
const C = '01a240e4-26d7-79b3-b850-bfdd13a7bc1f';

const quest = (extra: Partial<QuestPayload> = {}): QuestPayload => ({
  v: 1,
  title: 'The flooded crypt',
  summary: '',
  text: '',
  status: 'offered',
  origin: { worldId: null, text: '' },
  contractors: { parties: [], characters: [] },
  involved: [],
  objectives: [],
  reward: emptyReward(),
  deadline: null,
  ...extra,
});

const acceptance = (extra: Partial<QuestAcceptance>): QuestAcceptance => ({ questId: A, characterId: null, partyId: null, acceptedBy: C, createdAt: '2026-12-12T10:00:00Z', ...extra });

describe('quest payload, second stage', () => {
  it('keeps kind, category, veil, passages, advance and partial rewards', () => {
    const value = quest({
      kind: 'single',
      category: 'side',
      share: 'selected',
      audience: `c:${B}`,
      veil: { hint: 'A rumour at the inn' },
      veils: { [C]: 'Something glints' },
      advance: { xp: 0, coins: { gp: 10 }, items: [], text: '' },
      objectives: [{ id: A, text: 'Find the key', state: 'done', reward: { xp: 50, coins: {}, items: [], text: '' } }],
    });
    const parsed = parseQuest(JSON.parse(JSON.stringify(value)));
    expect(parsed).toMatchObject({ kind: 'single', category: 'side', share: 'selected', veil: { hint: 'A rumour at the inn' }, veils: { [C]: 'Something glints' } });
    expect(parsed?.advance?.coins).toEqual({ 'srd:gp': 10 });
    expect(parsed?.objectives[0].reward?.xp).toBe(50);
    expect(parseQuest({ ...value, category: 'Main quests' })).toBeNull();
    expect(parseQuest({ ...value, kind: 'raid' })).toBeNull();
    expect(parseQuest({ ...value, veils: { 'not-an-id': '' } })).toBeNull();
  });

  it('drafts and DM-only rows are not released', () => {
    expect(isReleased(quest({ status: 'draft' }), 'party')).toBe(false);
    expect(isReleased(quest(), 'gm')).toBe(false);
    expect(isReleased(quest(), 'selected')).toBe(true);
    expect(isReleased(quest({ share: 'selected' }), 'gm')).toBe(true);
  });

  it('lists earned rewards that are not handed out yet', () => {
    const value = quest({
      advance: { xp: 0, coins: { gp: 10 }, items: [], text: '' },
      objectives: [
        { id: A, text: 'One', state: 'done', reward: { xp: 50, coins: {}, items: [], text: '' } },
        { id: B, text: 'Two', state: 'open', reward: { xp: 70, coins: {}, items: [], text: '' } },
      ],
    });
    expect(duePayments(value, null, false).map((entry) => entry.part)).toEqual([A]);
    expect(duePayments(value, null, true).map((entry) => entry.part)).toEqual(['advance', A]);
    expect(duePayments(value, { paid: ['advance', A] }, true)).toEqual([]);
    const total = sumRewards(duePayments(value, null, true).map((entry) => entry.reward));
    expect(total).toMatchObject({ xp: 50, coins: { gp: 10 } });
    expect(parseQuestSecret({ v: 1, questId: A, notes: '', objectives: [], paid: ['advance', A, 'final'] })?.paid).toEqual(['advance', A, 'final']);
    expect(parseQuestSecret({ v: 1, questId: A, notes: '', objectives: [], paid: ['bribe'] })).toBeNull();
  });

  it('keeps the main category first and falls back to it', () => {
    expect(parseQuestSettings(DEFAULT_QUEST_SETTINGS)).toEqual(DEFAULT_QUEST_SETTINGS);
    expect(parseQuestSettings({ v: 1, categories: [{ id: 'side', name: '' }] })).toBeNull();
    expect(parseQuestSettings({ v: 1, categories: [{ id: 'main', name: '' }, { id: A, name: '' }] })).toBeNull();
    const settings = { v: 1 as const, categories: [{ id: 'main', name: 'Story' }, { id: A, name: 'Bram' }] };
    expect(questCategoryOf(quest({ category: A }), settings)).toBe(A);
    expect(questCategoryOf(quest({ category: 'side' }), settings)).toBe('main');
    expect(parseQuestVeil({ v: 1, questId: A, category: 'main', kind: 'party', hint: '' })).not.toBeNull();
  });

  it('accepts single quests by characters and party quests by parties', () => {
    expect(acceptanceFits(quest({ kind: 'single' }), acceptance({ characterId: B }))).toBe(true);
    expect(acceptanceFits(quest({ kind: 'single' }), acceptance({ characterId: B, partyId: C }))).toBe(false);
    expect(acceptanceFits(quest(), acceptance({ partyId: C }))).toBe(true);
    expect(acceptanceFits(quest(), acceptance({ characterId: B }))).toBe(false);
    const accepted = acceptedPayload(quest(), acceptance({ partyId: C, characterId: B }));
    expect(accepted.status).toBe('active');
    expect(accepted.contractors).toEqual({ parties: [C], characters: [] });
  });
});

describe('secret passages in texts', () => {
  const text = `Before ${veilToken(A)} middle ${veilToken(B)} after`;

  it('finds, resolves and reveals passages', () => {
    expect(veilIdsOf(text)).toEqual([A, B]);
    expect(resolveVeils(text, new Map([[A, 'the key']]), { [B]: '' }, 'veil')).toBe('Before the key middle [veil] after');
    expect(resolveVeils(text, new Map(), { [B]: 'a riddle' }, 'veil')).toBe('Before  middle [a riddle] after');
    expect(revealPassage(text, A, 'the key')).toBe(`Before the key middle ${veilToken(B)} after`);
    expect(keptHints(`only ${veilToken(B)}`, { [A]: 'x', [B]: 'y' })).toEqual({ [B]: 'y' });
  });

  it('keeps veil tokens through the mention parser', () => {
    expect(splitMentions(text).filter((segment) => 'ref' in segment)).toEqual([{ ref: `veil:${A}` }, { ref: `veil:${B}` }]);
  });

  it('parses fragments with the hold flag', () => {
    expect(parseTextFragment({ v: 1, entryId: A, audience: `p:${B}`, text: 'Secret', held: true })?.held).toBe(true);
    expect(parseTextFragment({ v: 1, entryId: A, audience: 'gm', text: 'Secret', held: false })).toBeNull();
    expect(parseTextFragment({ v: 1, entryId: A, audience: 'everyone', text: 'Secret' })).toBeNull();
  });
});

describe('quests stored DM-only before phase Q2', () => {
  // Old shape: visibility gm, a status other than draft, no share
  const old = { payload: quest({ status: 'offered' }), visibility: 'gm' as const };

  it('stay DM-only on quick changes and editor saves', () => {
    expect(old.payload.share).toBeUndefined();
    expect(questShare(old)).toBe('gm');
    expect(questStorage(questShare(old), 'active')).toEqual({ share: null, released: false });
    expect(isReleased(old.payload, 'gm')).toBe(false);
  });

  it('are released only by the Release action', () => {
    expect(releaseShare(old)).toBe('party');
    expect(questStorage(releaseShare(old), 'offered')).toEqual({ share: 'party', released: true });
  });

  it('keep the intended share of newer quests and drafts', () => {
    expect(questShare({ payload: quest({ status: 'draft', share: 'party' }), visibility: 'gm' })).toBe('party');
    expect(questStorage('party', 'draft')).toEqual({ share: 'party', released: false });
    expect(questShare({ payload: quest({ status: 'active' }), visibility: 'party' })).toBe('party');
  });
});

describe('acceptanceApplied', () => {
  const character = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
  const party = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
  const accept = (extra: Partial<QuestAcceptance>): QuestAcceptance => ({ questId: 'q', characterId: null, partyId: null, acceptedBy: 'u', createdAt: 't', ...extra });

  it('is true once the acceptor is a contractor, false for acceptances of quests never offered', () => {
    const applied = acceptedPayload(quest({ status: 'offered' }), accept({ characterId: character }));
    expect(acceptanceApplied(applied, accept({ characterId: character }))).toBe(true);
    expect(acceptanceApplied(quest({ status: 'active' }), accept({ characterId: character }))).toBe(false);
    expect(acceptanceApplied(acceptedPayload(quest({ status: 'offered' }), accept({ partyId: party })), accept({ partyId: party }))).toBe(true);
  });
});
