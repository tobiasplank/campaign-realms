import { describe, expect, it } from 'vitest';
import { applyDamage, emptyPlayState, type CharacterPlayState, type PlayLimits } from '../../play/state';
import type { EncounterEvent, PublicEvent } from '../events';
import { EMPTY_FORM, handedOver, readAgain, stillSeen, type HandOverForm, type Read } from '../handOverForm';
import { fightResult } from '../result';

const ANN = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const BEN = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const FIGHT = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set(['dm']), owners: new Map([[ANN, 'ann'], [BEN, 'ben']]) };
const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };
const pc = (pid: string, characterId: string) => ({ pid, name: pid, side: 'players' as const, kind: 'pc' as const, characterId });
const list: PublicEvent[] = [
  { t: 'start', title: 'Ambush' },
  { t: 'join', combatants: [pc('ann', ANN), pc('ben', BEN)] },
  { t: 'pchp', pid: 'ann', change: 'damage', amount: 4 },
  { t: 'pchp', pid: 'ben', change: 'damage', amount: 6 },
];
const events = list.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-22T10:00:00Z', event }));

const read = (sheets: Record<string, CharacterPlayState | null>) =>
  new Map(Object.entries(sheets).map(([id, sheet]): [string, Read] => [id, { values: sheet && { result: fightResult(sheet, limits, FIGHT, events, authority, id) } }]));
const hp = (form: HandOverForm<Read>, id: string) => form.people?.get(id)?.values?.result.after.hp;
const typed = (form: HandOverForm<Read>, id: string, value: number): HandOverForm<Read> => {
  const values = form.people?.get(id)?.values;
  if (!values) throw new Error('not read');
  return { ...form, changed: new Map(form.changed).set(id, { ...values.result.after, hp: value }) };
};
const well = emptyPlayState();
const trapped = applyDamage(well, limits, 5);

describe('handing over one character after the other', () => {
  it('asks again for the second one whose sheet changed while the first was handed over', () => {
    let form = typed(typed(readAgain<Read>(EMPTY_FORM, read({ [ANN]: well, [BEN]: well })), ANN, 28), BEN, 20);
    expect(form.renewed.size).toBe(0);

    // Ann is handed over; meanwhile Ben walked into a trap
    const first = read({ [ANN]: well, [BEN]: trapped });
    expect(stillSeen(form, first, ANN)).toBe(true);
    form = handedOver(readAgain(form, first), ANN);
    expect(form.renewed).toEqual(new Set([BEN]));
    expect(form.changed.has(BEN)).toBe(false);
    expect(hp(form, BEN)).toBe(19);

    // Handed over now, Ben gets the new values, not those typed for the old sheet
    const second = read({ [ANN]: well, [BEN]: trapped });
    expect(stillSeen(form, second, BEN)).toBe(true);
    expect(handedOver(readAgain(form, second), BEN).renewed.size).toBe(0);
  });

  it('stops the one being handed over when its own sheet changed', () => {
    const form = typed(readAgain<Read>(EMPTY_FORM, read({ [ANN]: well })), ANN, 28);
    const fresh = read({ [ANN]: trapped });
    expect(stillSeen(form, fresh, ANN)).toBe(false);
    expect(readAgain(form, fresh)).toMatchObject({ changed: new Map(), renewed: new Set([ANN]) });
  });

  it('notices a change also when the sheets are read because somebody joined the list', () => {
    const form = typed(readAgain<Read>(EMPTY_FORM, read({ [BEN]: well })), BEN, 20);
    const next = readAgain(form, read({ [ANN]: well, [BEN]: trapped }));
    expect([next.renewed, next.changed.size]).toEqual([new Set([BEN]), 0]);
    // A reading that began before she joined takes nothing away
    expect(hp(readAgain(next, read({ [BEN]: trapped })), ANN)).toBe(26);
  });

  it('keeps what was typed while nothing changed, and drops it when the sheet can no longer be read', () => {
    const form = typed(readAgain<Read>(EMPTY_FORM, read({ [BEN]: well })), BEN, 20);
    expect(readAgain(form, read({ [BEN]: well }))).toMatchObject({ changed: form.changed, renewed: new Set() });
    expect(readAgain(form, read({ [BEN]: null })).changed.size).toBe(0);
    expect(stillSeen(form, read({ [BEN]: null }), BEN)).toBe(false);
  });
});
