import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { closedFights, withoutFights } from '../markers';
import { bookEncounterChanges } from '../pcSync';
import { takeOver } from '../handedOver';
import { changedFields, fightResult, resultRequest, sameResult } from '../result';
import type { PlayRequestBody } from '../../play/requests';
import { applyDamage, currentHp, emptyPlayState, heal, parsePlayState, setCondition, setExhaustion, type CharacterPlayState, type PlayLimits } from '../../play/state';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const FIGHT = '01a2425b-785b-7000-8000-0000000000e1';
const OTHER = '01a2425b-785b-7000-8000-0000000000e2';
const authority = { dmIds: new Set(['dm']), owners: new Map([[BRAM, 'player']]) };
const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };

const fight = (...more: (PublicEvent | DmEvent)[]): EncounterEvent[] =>
  [
    { t: 'start' as const, title: 'Ambush' },
    { t: 'join' as const, combatants: [{ pid: 'bram', name: 'Bram', side: 'players' as const, kind: 'pc' as const, characterId: BRAM }] },
    { t: 'pchp' as const, pid: 'bram', change: 'damage' as const, amount: 12 },
    { t: 'cond' as const, pid: 'bram', condition: 'poisoned' as const, on: true },
    ...more,
  ].map((event, index) => ({ seq: index + 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-22T10:00:00Z', event }));

/** What the owner's browser does with the request */
const apply = (state: CharacterPlayState, body: PlayRequestBody): CharacterPlayState => {
  if (body.kind !== 'change' || !body.result || !body.fight) throw new Error('not handed over');
  const next = takeOver(state, limits, body.fight, body.result);
  if (!parsePlayState(JSON.parse(JSON.stringify(next)))) throw new Error('refused');
  return next;
};
/** The markers of all but these fights go, as the owner's browser does once nothing handed over waits */
const cleared = (state: CharacterPlayState, ...open: string[]) => withoutFights(state, closedFights(state, new Set(open)));
const resultOf = (state: CharacterPlayState, events = fight()) => fightResult(state, limits, FIGHT, events, authority, BRAM);

describe('the result of a fight for a character that has not booked it', () => {
  it('shows the values now and after the fight, and only what differs', () => {
    const result = fightResult(emptyPlayState(), limits, FIGHT, fight(), authority, BRAM);
    expect(result.now).toMatchObject({ hp: 30, conditions: [] });
    expect(result.after).toMatchObject({ hp: 18, conditions: ['poisoned'] });
    expect(changedFields(result)).toEqual(['hp', 'conditions']);
  });

  it('changes nothing for a character that booked it', () => {
    const booked = bookEncounterChanges(emptyPlayState(), limits, FIGHT, fight(), authority, BRAM).state;
    expect(changedFields(fightResult(booked, limits, FIGHT, fight(), authority, BRAM))).toEqual([]);
  });

  it('hands the values over so that the owner books nothing on top', () => {
    const events = fight();
    const state = emptyPlayState();
    const result = resultOf(state, events);
    const taken = apply(state, resultRequest(result, FIGHT, events.length, result.after, 1));
    expect(currentHp(taken, limits)).toBe(18);
    expect(taken.conditions).toEqual(['poisoned']);
    const again = bookEncounterChanges(taken, limits, FIGHT, events, authority, BRAM);
    expect(again.booked).toBe(0);
    expect(currentHp(again.state, limits)).toBe(18);
  });

  it('counts once when the owner booked the fight just before the request arrived', () => {
    const events = fight();
    const result = resultOf(emptyPlayState(), events);
    const request = resultRequest(result, FIGHT, events.length, result.after, 1);
    const booked = bookEncounterChanges(emptyPlayState(), limits, FIGHT, events, authority, BRAM).state;
    expect(currentHp(apply(booked, request), limits)).toBe(18);
    // Only what the DM role changed itself comes on top
    const kinder = resultRequest(result, FIGHT, events.length, { ...result.after, hp: 20, conditions: [] }, 1);
    const both = apply(booked, kinder);
    expect([currentHp(both, limits), both.conditions ?? []]).toEqual([20, []]);
  });

  it('takes the values a DM role changed, and clears death saves above 0 hit points', () => {
    const state = applyDamage(setExhaustion(emptyPlayState(), 1), limits, 30);
    const values = { hp: 7, temp: 4, conditions: [], successes: 1, failures: 2, exhaustion: 0 };
    const taken = apply(state, resultRequest(resultOf(state), FIGHT, 4, values, 1));
    expect(currentHp(taken, limits)).toBe(7);
    expect(taken.tempHp).toBe(4);
    expect(taken.exhaustion ?? 0).toBe(0);
    expect(taken.deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('keeps the marker of a fight that runs meanwhile', () => {
    const state: CharacterPlayState = { ...emptyPlayState(), encounter: { id: OTHER, seq: 9 } };
    const taken = apply(state, resultRequest(resultOf(state), FIGHT, 4, { hp: 20, temp: 0, conditions: [], successes: 0, failures: 0, exhaustion: 0 }, 1));
    expect(taken.encounter).toMatchObject({ id: OTHER, seq: 9 });
    expect(taken.fights).toEqual([{ id: FIGHT, seq: 5 }]);
  });
});

describe('a sheet that goes on after its values were read', () => {
  const handOver = (state: CharacterPlayState) => {
    const result = resultOf(state);
    return resultRequest(result, FIGHT, 4, result.after, 1);
  };

  it('keeps the damage of a trap', () => {
    const request = handOver(emptyPlayState());
    const taken = apply(applyDamage(emptyPlayState(), limits, 10), request);
    expect([currentHp(taken, limits), taken.conditions]).toEqual([8, ['poisoned']]);
  });

  it('keeps what a rest gave back', () => {
    const hurt = applyDamage(emptyPlayState(), limits, 15);
    const request = handOver(hurt);
    expect(resultOf(hurt).after.hp).toBe(3);
    expect(currentHp(apply(heal(hurt, limits, 15), request), limits)).toBe(18);
  });

  it('keeps the marker and the track of the next fight', () => {
    const request = handOver(emptyPlayState());
    const next: CharacterPlayState = { ...setCondition(emptyPlayState(), 'prone', true), encounter: { id: OTHER, seq: 7 } };
    const taken = apply(next, request);
    expect(taken.encounter).toEqual({ id: OTHER, seq: 7 });
    expect(taken.fights).toEqual([{ id: FIGHT, seq: 5 }]);
    expect([...(taken.conditions ?? [])].sort()).toEqual(['poisoned', 'prone']);
  });

  it('is seen as another one when the DM role reads it again', () => {
    const before = resultOf(emptyPlayState());
    expect(sameResult(before, resultOf(emptyPlayState()))).toBe(true);
    expect(sameResult(before, resultOf(applyDamage(emptyPlayState(), limits, 10)))).toBe(false);
    expect(sameResult(before, resultOf(bookEncounterChanges(emptyPlayState(), limits, FIGHT, fight(), authority, BRAM).state))).toBe(false);
  });
});

describe('two sides that take over at once', () => {
  const pchp = (change: 'damage' | 'heal' | 'temp', amount: number) => ({ t: 'pchp' as const, pid: 'bram', change, amount });
  const events = (...list: PublicEvent[]) => fight().slice(0, 2).concat(fight(...list).slice(4)).map((item, index) => ({ ...item, seq: index + 1 }));
  const read = (state: CharacterPlayState, id: string, list: EncounterEvent[], max = limits) => fightResult(state, max, id, list, authority, BRAM);
  const request = (state: CharacterPlayState, id: string, list: EncounterEvent[]) => {
    const result = read(state, id, list);
    return resultRequest(result, id, list.length, result.after, 1);
  };
  const book = (state: CharacterPlayState, id: string, list: EncounterEvent[]) => bookEncounterChanges(state, limits, id, list, authority, BRAM).state;
  const at = (hp: number) => applyDamage(emptyPlayState(), limits, 30 - hp);

  it('counts the damage once when the device booked it while the DM role still read the old sheet', () => {
    const list = events(pchp('damage', 1));
    const waiting = request(emptyPlayState(), FIGHT, list);
    const device = book(emptyPlayState(), FIGHT, list);
    // The marker stays while the request waits, whatever else is booked meanwhile
    const later = book(device, OTHER, events(pchp('damage', 2)));
    const taken = apply(later, waiting);
    expect(currentHp(taken, limits)).toBe(27);
    // The page closed before the request was removed: it comes once more
    expect(apply(taken, waiting)).toBe(taken);
    expect(currentHp(cleared(taken), limits)).toBe(27);
  });

  it('books only the rest when the device had a part of the fight', () => {
    const list = events(pchp('damage', 5), pchp('damage', 7));
    const waiting = request(emptyPlayState(), FIGHT, list);
    expect(currentHp(apply(book(emptyPlayState(), FIGHT, list.slice(0, 3)), waiting), limits)).toBe(18);
  });

  it('takes back what the device had booked before the DM role corrected it', () => {
    const list = events(pchp('damage', 5), { t: 'pcundo', event: 3 }, pchp('damage', 2));
    const waiting = request(emptyPlayState(), FIGHT, list);
    expect(currentHp(apply(book(emptyPlayState(), FIGHT, list.slice(0, 3)), waiting), limits)).toBe(28);
  });

  it('keeps a death when another fight was taken over first', () => {
    const first = request(emptyPlayState(), OTHER, events(pchp('damage', 4)));
    const list = events(pchp('damage', 30), pchp('damage', 3), pchp('damage', 3), pchp('damage', 3));
    expect(read(emptyPlayState(), FIGHT, list).after).toMatchObject({ hp: 0, failures: 3 });
    const second = request(emptyPlayState(), FIGHT, list);
    for (const order of [[first, second], [second, first]]) {
      const taken = order.reduce(apply, emptyPlayState());
      expect([currentHp(taken, limits), taken.deathSaves]).toEqual([0, { successes: 0, failures: 3 }]);
    }
  });

  it('keeps failed death saves when the sheet took damage meanwhile', () => {
    const waiting = request(emptyPlayState(), FIGHT, events(pchp('damage', 30), pchp('damage', 3)));
    expect(apply(at(26), waiting)).toMatchObject({ damage: 30, deathSaves: { successes: 0, failures: 1 } });
  });

  it('takes the fight from temporary hit points the sheet has now', () => {
    const before = { ...emptyPlayState(), tempHp: 5, tempMax: 5 };
    const waiting = request(before, FIGHT, events(pchp('damage', 5)));
    const taken = apply({ ...emptyPlayState(), tempHp: 8, tempMax: 8 }, waiting);
    expect([currentHp(taken, limits), taken.tempHp]).toEqual([30, 3]);
  });

  it('leaves no failed save above 0 hit points after a new level', () => {
    const waiting = request(emptyPlayState(), FIGHT, events(pchp('damage', 30), pchp('damage', 3)));
    const grown = { ...limits, maxHp: 38 };
    const values = (state: CharacterPlayState) => {
      if (waiting.kind !== 'change' || !waiting.result) throw new Error('not handed over');
      const taken = takeOver(state, grown, FIGHT, waiting.result);
      return [currentHp(taken, grown), taken.deathSaves.failures];
    };
    expect(values(emptyPlayState())).toEqual([5, 0]);
    // The device had booked the fight before the level
    expect(values(book(emptyPlayState(), FIGHT, events(pchp('damage', 30), pchp('damage', 3))))).toEqual([8, 0]);
  });

  it('adds what the DM role changed to a sheet that went on, a death taken back included', () => {
    const dead = events(pchp('damage', 30), pchp('damage', 3), pchp('damage', 3), pchp('damage', 3));
    const result = read(emptyPlayState(), FIGHT, dead);
    const kinder = resultRequest(result, FIGHT, dead.length, { ...result.after, hp: 6, successes: 0, failures: 0 }, 1);
    expect(apply(at(26), kinder)).toMatchObject({ damage: 24, deathSaves: { successes: 0, failures: 0 } });
    const hurt = events(pchp('damage', 12));
    const seen = read(emptyPlayState(), FIGHT, hurt);
    expect(currentHp(apply(at(26), resultRequest(seen, FIGHT, hurt.length, { ...seen.after, hp: 20 }, 1)), limits)).toBe(16);
  });
});

describe('markers of fights that are gone', () => {
  it('drops the marker of a fight deleted without the owner and keeps the values', () => {
    // Half of the fight was booked before the owner went offline
    const half = bookEncounterChanges(emptyPlayState(), limits, FIGHT, fight().slice(0, 3), authority, BRAM).state;
    expect(half.encounter?.id).toBe(FIGHT);
    const back = cleared(half);
    expect(back.encounter).toBeUndefined();
    expect(currentHp(back, limits)).toBe(18);
    expect(back.conditions ?? []).toEqual([]);
  });

  it('keeps markers of open fights and returns the same state when nothing goes', () => {
    const state: CharacterPlayState = { ...emptyPlayState(), encounter: { id: OTHER, seq: 9 }, fights: [{ id: FIGHT, seq: 4 }] };
    expect(cleared(state, OTHER, FIGHT)).toBe(state);
    const next = cleared(state, OTHER);
    expect(next.encounter?.id).toBe(OTHER);
    expect(next.fights).toBeUndefined();
  });
});
