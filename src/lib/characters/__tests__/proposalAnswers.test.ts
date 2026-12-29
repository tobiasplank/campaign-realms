import { describe, expect, it } from 'vitest';
import type { DmProposal, PlayerAnswers } from '../../rules/srd521/proposals';
import { answersSaySomething } from '../proposals';

const proposal: DmProposal = {
  version: 1,
  message: '',
  items: ['one', 'two'].map((id) => ({ id, label: '', comment: '', change: { kind: 'story', field: 'ideals', text: id } })),
};
const answers = (...given: [id: string, accepted: boolean, comment: string][]): PlayerAnswers => ({ version: 1, answers: given.map(([id, accepted, comment]) => ({ id, accepted, comment })) });

describe('answersSaySomething', () => {
  it('needs no reading when every point is accepted without a word', () => {
    expect(answersSaySomething({ proposal, answers: answers(['one', true, ''], ['two', true, '  ']) })).toBe(false);
  });

  it('shows a declined point, a comment and what is missing', () => {
    expect(answersSaySomething({ proposal, answers: answers(['one', true, ''], ['two', false, '']) })).toBe(true);
    expect(answersSaySomething({ proposal, answers: answers(['one', true, 'Thanks'], ['two', true, '']) })).toBe(true);
    expect(answersSaySomething({ proposal, answers: answers(['one', true, '']) })).toBe(true);
    expect(answersSaySomething({ proposal, answers: null })).toBe(true);
  });
});
