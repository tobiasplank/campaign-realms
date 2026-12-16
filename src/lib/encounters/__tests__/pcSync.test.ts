import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { bookEncounterChanges, pcHitPoints } from '../pcSync';
import { deriveState } from '../state';
import { applyDamage, applyDeathSave, currentHp, emptyPlayState, isDead, parsePlayState, setExhaustion, type PlayLimits } from '../../play/state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const ENCOUNTER = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
const limits: PlayLimits = { maxHp: 11, conModifier: 2, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-12T10:00:00Z', event });

const events = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }] }),
    ev({ t: 'pchp', pid: 'bram', change: 'temp', amount: 3 }),
    ev({ t: 'pchp', pid: 'bram', change: 'damage', amount: 7 }),
    // A player can't hurt a character
    ev({ t: 'pchp', pid: 'bram', change: 'damage', amount: 100 }, PLAYER),
  ];
};

describe('booking encounter changes into the play state', () => {
  it('books each change by DM roles once', () => {
    const list = events();
    const first = bookEncounterChanges(emptyPlayState(), limits, ENCOUNTER, list, authority, BRAM);
    expect(first.booked).toBe(2);
    expect(pcHitPoints(first.state, limits)).toEqual({ hp: 7, hpMax: 11, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } });
    expect(first.state.encounter).toMatchObject({ id: ENCOUNTER, seq: 4, track: { from: 0, own: [] } });
    expect(parsePlayState(first.state)).toEqual(first.state);

    const again = bookEncounterChanges(first.state, limits, ENCOUNTER, list, authority, BRAM);
    expect(again.booked).toBe(0);
    expect(again.state).toBe(first.state);

    list.push(ev({ t: 'pchp', pid: 'bram', change: 'damage', amount: 9, critical: true }), ev({ t: 'pchp', pid: 'bram', change: 'heal', amount: 4 }));
    const later = bookEncounterChanges(first.state, limits, ENCOUNTER, list, authority, BRAM);
    expect(later.booked).toBe(2);
    expect(pcHitPoints(later.state, limits).hp).toBe(4);
  });

  it('shows reported hit points and open changes to every reader', () => {
    const list = events();
    expect(deriveState(list, authority).combatants[0].pendingHp).toBe(2);
    list.push(ev({ t: 'pcstate', pid: 'bram', hp: 7, hpMax: 11, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } }, PLAYER));
    const item = deriveState(list, authority).combatants[0];
    expect(item.pendingHp).toBe(0);
    expect(item.pc?.hp).toBe(7);
  });

  it('books conditions and death saves, and asks concentrating characters for saves', () => {
    const list = events();
    list.push(ev({ t: 'cond', pid: 'bram', condition: 'prone', on: true }));
    list.push(ev({ t: 'conc', pid: 'bram', on: true }, PLAYER));
    list.push(ev({ t: 'pchp', pid: 'bram', change: 'damage', amount: 12 }));
    let state = deriveState(list, authority);
    expect(state.combatants[0].concChecks).toEqual([10]);
    list.push(ev({ t: 'concsave', pid: 'bram', dc: 10, mode: 'normal', dice: [5], mod: 2 }, PLAYER));
    state = deriveState(list, authority);
    expect(state.combatants[0].concentrating).toBe(false);
    list.push(ev({ t: 'deathsave', pid: 'bram', die: 4 }, PLAYER));
    const booked = bookEncounterChanges(emptyPlayState(), limits, ENCOUNTER, list, authority, BRAM);
    expect(booked.state.conditions).toEqual(['prone']);
    expect(booked.state.deathSaves).toEqual({ successes: 0, failures: 1 });
    expect(pcHitPoints(booked.state, limits)).toMatchObject({ hp: 0, dying: true });
  });
});

describe('correcting a death in the fight (S0, B1)', () => {
  const dead = () => {
    let state = applyDamage(emptyPlayState(), limits, 11);
    for (let i = 0; i < 3; i++) state = applyDeathSave(state, limits, 5);
    return state;
  };
  const fight = (...more: EncounterEvent[]): EncounterEvent[] => {
    seq = 0;
    return [ev({ t: 'start', title: 'Ambush' }), ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }] }), ...more];
  };

  it('parses the correction and rejects its options on other changes', () => {
    expect(parsePublicEvent({ t: 'pchp', pid: 'bram', change: 'revive', amount: 4, lower: true })).toEqual({ t: 'pchp', pid: 'bram', change: 'revive', amount: 4, lower: true });
    expect(parsePublicEvent({ t: 'pchp', pid: 'bram', change: 'revive', amount: 0 })).toBeNull();
    expect(parsePublicEvent({ t: 'pchp', pid: 'bram', change: 'heal', amount: 4, lower: true })).toBeNull();
    expect(parsePublicEvent({ t: 'pchp', pid: 'bram', change: 'revive', amount: 4, lower: false })).toBeNull();
  });

  it('brings a dead character back where healing does nothing', () => {
    const list = fight();
    list.push(ev({ t: 'pchp', pid: 'bram', change: 'heal', amount: 5 }));
    const healed = bookEncounterChanges(dead(), limits, ENCOUNTER, list, authority, BRAM);
    expect(isDead(healed.state)).toBe(true);
    list.push(ev({ t: 'pchp', pid: 'bram', change: 'revive', amount: 4 }));
    const back = bookEncounterChanges(healed.state, limits, ENCOUNTER, list, authority, BRAM);
    expect(isDead(back.state)).toBe(false);
    expect(currentHp(back.state, limits)).toBe(4);
    expect(pcHitPoints(back.state, limits).deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('lowers Exhaustion 6 only when asked', () => {
    const exhausted = setExhaustion(emptyPlayState(), 6);
    const kept = bookEncounterChanges(exhausted, limits, ENCOUNTER, fight(ev({ t: 'pchp', pid: 'bram', change: 'revive', amount: 11 })), authority, BRAM);
    expect(isDead(kept.state)).toBe(true);
    const lowered = bookEncounterChanges(exhausted, limits, ENCOUNTER, fight(ev({ t: 'pchp', pid: 'bram', change: 'revive', amount: 11, lower: true })), authority, BRAM);
    expect(lowered.state.exhaustion).toBe(5);
    expect(isDead(lowered.state)).toBe(false);
  });

  it('ignores a correction a player sends', () => {
    const forged = bookEncounterChanges(dead(), limits, ENCOUNTER, fight(ev({ t: 'pchp', pid: 'bram', change: 'revive', amount: 11 }, PLAYER)), authority, BRAM);
    expect(isDead(forged.state)).toBe(true);
    expect(forged.booked).toBe(0);
  });
});
