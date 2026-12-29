import { describe, expect, it } from 'vitest';
import type { StreamRoll } from '../../campaign/rollStream';
import { answerIn, askOf, parseAskedChecks, shownAnswer, withAnswers } from '../askedChecks';
import { parseRollAsk } from '../requests';

const CHARACTER = '01900000-0000-7000-8000-000000000001';
const REQUEST = '01900000-0000-7000-8000-000000000002';
const OWNER = '01900000-0000-7000-8000-000000000003';
const NOON = Date.parse('2026-12-29T12:00:00Z');
const person = (at = NOON) => ({ characterId: CHARACTER, requestId: REQUEST, at });

const roll = (more: Partial<StreamRoll> & { label?: string; after?: number } = {}): StreamRoll => {
  const { label = 'Wahrnehmung', after = 5, ...rest } = more;
  return {
    v: 1,
    id: 'r',
    senderId: OWNER,
    senderName: 'Jonas',
    createdAt: new Date(NOON + after * 1000).toISOString(),
    characterName: 'Tamsin Rohr',
    occasion: { kind: 'sheet', roll: 'skill', label },
    formula: '1d20+4',
    groups: [[11]],
    modifier: 4,
    total: 15,
    ...rest,
  };
};
const answer = (rolls: StreamRoll[]) => answerIn(REQUEST, OWNER, rolls);

describe('the answer to an asked roll', () => {
  it('is the roll that names the request', () => {
    expect(answer([roll({ ask: REQUEST })])).toEqual({ kind: 'rolled', total: 15 });
    expect(answer([])).toBeNull();
  });

  it('is never a roll of the own, before, meanwhile or later', () => {
    const missed = roll({ ask: REQUEST, total: 8 });
    expect(answer([roll({ total: 19 })])).toBeNull();
    expect(answer([roll({ total: 19, after: 600 }), missed, roll({ total: 20, after: 1 })])).toEqual({ kind: 'rolled', total: 8 });
    expect(answer([roll({ ask: CHARACTER })])).toBeNull();
    expect(answer([roll({ ask: REQUEST, senderId: CHARACTER })])).toBeNull();
  });

  it('takes a repeated die, in whatever order the stream comes', () => {
    const again = roll({ ask: REQUEST, label: 'Wahrnehmung, wiederholt', total: 22, after: 9 });
    const first = roll({ ask: REQUEST });
    expect(answer([again, first])).toMatchObject({ total: 22 });
    expect(answer([first, again])).toMatchObject({ total: 22 });
  });

  it('says why nothing was rolled', () => {
    const none = { ask: REQUEST, formula: '', groups: [], modifier: undefined, total: undefined };
    expect(answer([roll({ ...none, occasion: { kind: 'unrolled', label: 'x' } })])).toEqual({ kind: 'declined' });
    expect(answer([roll({ ...none, occasion: { kind: 'unrolled', label: 'x', fails: ['stunned'] } })])).toEqual({ kind: 'fails', conditions: ['stunned'] });
  });

  it('meets the Difficulty Class or not', () => {
    expect(shownAnswer({ kind: 'rolled', total: 15 }, 15)).toEqual({ kind: 'rolled', total: 15, made: true });
    expect(shownAnswer({ kind: 'rolled', total: 15 }, 16)).toMatchObject({ made: false });
    expect(shownAnswer({ kind: 'rolled', total: 15 }, null)).toMatchObject({ made: null });
    expect(shownAnswer({ kind: 'declined' }, 15)).toEqual({ kind: 'declined' });
  });

  it('stays in the list when the roll has left the stream', () => {
    const list = [{ check: 'skill:perception', dc: 15, people: [person()] }];
    const kept = withAnswers(list, () => answer([roll({ ask: REQUEST })]));
    expect(kept[0].people[0].answer).toEqual({ kind: 'rolled', total: 15 });
    expect(withAnswers(kept, () => null)).toBe(kept);
    expect(withAnswers(kept, () => ({ kind: 'rolled', total: 15 }))).toBe(kept);
    expect(parseAskedChecks(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  });
});

describe('asking', () => {
  it('sends the value of the sheet, in the form the player reads', () => {
    const entry = { key: 'save:wis', kind: 'save' as const, ability: 'wis' as const, name: 'Weisheit', modifier: 2, words: [] };
    const ask = askOf(entry, 'Rettungswurf Weisheit');
    expect(ask).toEqual({ type: 'd20', kind: 'save', label: 'Rettungswurf Weisheit', modifier: 2, ability: 'wis' });
    expect(parseRollAsk(ask)).toEqual(ask);
    expect(askOf({ ...entry, modifier: null }, 'x')).toBeNull();
  });
});

describe('the list this tab keeps', () => {
  const kept = { check: 'skill:perception', dc: 15, people: [person()] };
  it('is read as it was stored', () => {
    expect(parseAskedChecks(JSON.parse(JSON.stringify([kept, { ...kept, dc: null }])))).toEqual([kept, { ...kept, dc: null }]);
  });
  it.each([
    [{}],
    [[{ ...kept, name: 'Tamsin' }]],
    [[{ ...kept, check: 'skill:dancing' }]],
    [[{ ...kept, dc: 0 }]],
    [[{ ...kept, dc: 41 }]],
    [[{ ...kept, people: [] }]],
    [[{ ...kept, people: [{ ...person(), at: -1 }] }]],
    [[{ ...kept, people: [{ ...person(), requestId: 'x' }] }]],
    [[{ ...kept, people: [{ ...person(), answer: { kind: 'none' } }] }]],
    [[{ ...kept, people: [{ ...person(), answer: { kind: 'rolled', total: 1.5 } }] }]],
    [[{ ...kept, people: [{ ...person(), answer: { kind: 'fails', conditions: ['sleepy'] } }] }]],
    [Array.from({ length: 6 }, () => kept)],
  ])('refuses anything else', (value) => {
    expect(parseAskedChecks(value)).toBeNull();
  });
});
