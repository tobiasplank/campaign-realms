import { describe, expect, it } from 'vitest';
import type { StreamRoll } from '../../campaign/rollStream';
import { answerOf, askedAgain, askOf, parseAskedChecks, type Asked } from '../askedChecks';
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
const asked = (more: Partial<Asked> = {}): Asked => ({ label: 'Wahrnehmung', dc: 15, person: person(), name: 'Tamsin Rohr', ownerId: OWNER, until: null, waiting: false, ...more });

describe('the answer to an asked roll', () => {
  it('waits while the request is on the server or nobody knows', () => {
    expect(answerOf(asked({ waiting: true }), [roll()])).toEqual({ kind: 'waiting' });
    expect(answerOf(asked({ waiting: null }), [])).toEqual({ kind: 'waiting' });
  });

  it('is the total, and whether it meets the Difficulty Class', () => {
    expect(answerOf(asked(), [roll()])).toEqual({ kind: 'rolled', total: 15, made: true });
    expect(answerOf(asked({ dc: 16 }), [roll()])).toEqual({ kind: 'rolled', total: 15, made: false });
    expect(answerOf(asked({ dc: null }), [roll()])).toEqual({ kind: 'rolled', total: 15, made: null });
  });

  it('takes a repeated die, in whatever order the stream comes', () => {
    const again = roll({ label: 'Wahrnehmung, wiederholt', total: 22, after: 9 });
    expect(answerOf(asked(), [again, roll()])).toMatchObject({ total: 22 });
    expect(answerOf(asked(), [roll(), again])).toMatchObject({ total: 22 });
  });

  it('leaves out rolls of others, of other checks and from before or after', () => {
    const none = { kind: 'none' };
    expect(answerOf(asked(), [roll({ characterName: 'Bram Eisenhand' })])).toEqual(none);
    expect(answerOf(asked(), [roll({ senderId: CHARACTER })])).toEqual(none);
    expect(answerOf(asked(), [roll({ label: 'Heimlichkeit' })])).toEqual(none);
    expect(answerOf(asked(), [roll({ after: -5 })])).toEqual(none);
    expect(answerOf(asked({ until: NOON + 3000 }), [roll()])).toEqual(none);
  });

  it('ends where the same character is asked for the same check again', () => {
    const list = [{ check: 'skill:perception', dc: null, people: [person(NOON + 60_000)] }, { check: 'skill:stealth', dc: null, people: [person(NOON + 30_000)] }, { check: 'skill:perception', dc: 15, people: [person()] }];
    expect(askedAgain(list, 'skill:perception', person())).toBe(NOON + 60_000);
    expect(askedAgain(list, 'skill:perception', person(NOON + 60_000))).toBeNull();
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
    [Array.from({ length: 6 }, () => kept)],
  ])('refuses anything else', (value) => {
    expect(parseAskedChecks(value)).toBeNull();
  });
});
