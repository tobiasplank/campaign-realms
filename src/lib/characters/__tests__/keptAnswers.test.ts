import { describe, expect, it } from 'vitest';
import type { ProposalItem } from '../../rules/srd521/proposals';
import { keptAnswers, proposalNow, type DraftAnswer } from '../keptAnswers';

const story = (id: string, text: string, comment = ''): ProposalItem => ({ id, label: '', comment, change: { kind: 'story', field: 'backstory', text } });
const answered = (items: ProposalItem[], answers: Record<string, Partial<DraftAnswer>>) => {
  const start = keptAnswers(items, {}, []);
  return Object.fromEntries(Object.entries(start).map(([id, answer]) => [id, { ...answer, ...answers[id] }]));
};

describe('answers to a proposal that are not sent yet', () => {
  const items = [story('a', 'Raised by the sea'), story('b', 'Fears the dark')];

  it('start empty, or with what was sent before', () => {
    const start = keptAnswers(items, {}, [{ id: 'b', accepted: false, comment: 'No' }]);
    expect(start.a).toMatchObject({ accepted: null, comment: '' });
    expect(start.b).toMatchObject({ accepted: false, comment: 'No' });
  });

  it('stay when the same proposal is loaded again', () => {
    const held = answered(items, { a: { accepted: true }, b: { comment: 'Half a sen' } });
    expect(keptAnswers(structuredClone(items), held, [])).toEqual(held);
  });

  it('win over what was sent before', () => {
    const held = answered(items, { a: { accepted: true, comment: 'Yes now' } });
    expect(keptAnswers(items, held, [{ id: 'a', accepted: false, comment: 'No' }]).a).toMatchObject({ accepted: true, comment: 'Yes now' });
  });

  it('keep the comment but ask again where the point changed', () => {
    const held = answered(items, { a: { accepted: true, comment: 'Nice' }, b: { accepted: false } });
    const next = keptAnswers([story('a', 'Raised in the mountains'), items[1]], held, []);
    expect(next.a).toMatchObject({ accepted: null, comment: 'Nice', again: true });
    expect(next.b).toEqual(held.b);
    // Loaded once more before the player decided
    expect(keptAnswers([story('a', 'Raised in the mountains'), items[1]], next, [])).toEqual(next);
  });

  it('ask again where only the DM’s words to a point changed', () => {
    const held = answered(items, { a: { accepted: true } });
    expect(keptAnswers([story('a', 'Raised by the sea', 'Really?'), items[1]], held, []).a).toMatchObject({ accepted: null, again: true });
  });

  it('do not ask again where the player had only written', () => {
    const held = answered(items, { a: { comment: 'Hm' } });
    expect(keptAnswers([story('a', 'Other'), items[1]], held, []).a).toEqual({ accepted: null, comment: 'Hm', about: expect.any(String) });
  });

  it('have an entry for new points and none for removed ones', () => {
    const held = answered(items, { a: { accepted: true } });
    const next = keptAnswers([items[0], story('c', 'New')], held, []);
    expect(Object.keys(next)).toEqual(['a', 'c']);
    expect(next.a).toEqual(held.a);
  });

  it('come back for the same points of a proposal that was taken back and sent anew', () => {
    const held = answered(items, { a: { accepted: true, comment: 'Nice' }, b: { accepted: false } });
    const next = keptAnswers([story('x', 'Raised by the sea'), story('y', 'Fears the light')], held, []);
    expect(next.x).toEqual(held.a);
    expect(next.y).toMatchObject({ accepted: null, comment: '' });
  });

  it('are never copied to a second point that says the same', () => {
    const held = answered(items, { a: { accepted: true, comment: 'Nice' } });
    const next = keptAnswers([...items, story('c', 'Raised by the sea')], held, []);
    expect(next.a).toEqual(held.a);
    expect(next.c).toMatchObject({ accepted: null, comment: '' });
  });

  it('stay away where nobody can tell which of two alike points was meant', () => {
    const one = answered(items, { a: { accepted: true } });
    const twice = keptAnswers([story('x', 'Raised by the sea'), story('y', 'Raised by the sea')], one, []);
    expect([twice.x.accepted, twice.y.accepted]).toEqual([null, null]);
    const both = answered([story('a', 'Same'), story('b', 'Same')], { a: { accepted: true }, b: { accepted: false } });
    expect(keptAnswers([story('x', 'Same')], both, []).x.accepted).toBeNull();
  });
});

describe('the proposal an answer is meant for', () => {
  const shown = { revision: 1, proposal: { version: 1 as const, message: '', items: [story('a', 'Raised by the sea')] } };

  it('is answered only while it is the one the player sees', () => {
    expect(proposalNow(shown, 'sent', structuredClone(shown))).toBe('same');
    expect(proposalNow(shown, 'sent', { ...shown, revision: 2 })).toBe('changed');
    expect(proposalNow(shown, undefined, null)).toBe('gone');
    expect(proposalNow(shown, 'draft', null)).toBe('gone');
    expect(proposalNow(shown, 'answered', null)).toBe('answered');
  });

  it('is another one when it was taken back and sent anew with the same number', () => {
    expect(proposalNow(shown, 'sent', { revision: 1, proposal: { ...shown.proposal, items: [story('x', 'Raised in the mountains')] } })).toBe('changed');
  });
});
