import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { bookEncounterChanges, pcHitPoints } from '../pcSync';
import { deriveState } from '../state';
import { emptyPlayState, parsePlayState, type PlayLimits } from '../../play/state';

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
    expect(first.state.encounter).toEqual({ id: ENCOUNTER, seq: 4 });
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
