/**
 * Players take back their own last action (plan
 * 20261215_plan_session_one_feedback.md, S1): only the owner, only the last
 * action, only while its turn runs and before a DM role corrected it; its
 * effects count as if it never happened.
 */
import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { deriveState, lastAction, type Combatant } from '../state';
import { paidForCast, parseActionPaid, refundPaid } from '../../play/paid';
import { emptyPlayState, type PlayLimits } from '../../play/state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const OTHER = 'other-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const TAMSIN = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER], [TAMSIN, OTHER]]) };
const own = (item: Combatant) => item.characterId === BRAM;

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-17T10:00:00Z', event });

function fight(): EncounterEvent[] {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({
      t: 'join',
      combatants: [
        { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
        { pid: 'tamsin', name: 'Tamsin', side: 'players', kind: 'pc', characterId: TAMSIN },
        { pid: 'g1', name: 'Goblin', side: 'enemies', kind: 'monster' },
      ],
    }),
    ev({ t: 'stats', entries: [{ pid: 'g1', ac: 15, hpMax: 7, initMod: 2, attacks: [] }] }, DM, 'gm'),
    ev({ t: 'inits', rolls: [{ pid: 'bram', value: 15, dice: [13], mod: 2 }, { pid: 'g1', value: 10, dice: [8], mod: 2 }, { pid: 'tamsin', value: 5, dice: [3], mod: 2 }] }),
    ev({ t: 'turn', pid: 'bram', round: 1 }),
  ];
}

/** Bram's Fire Bolt on the goblin, resolved by the DM's browser as a hit */
function fireBolt(list: EncounterEvent[], amount: number): number {
  list.push(ev({ t: 'attack', pid: 'bram', target: 'g1', name: 'Fire Bolt', mode: 'normal', dice: [15], mod: 5, damage: null, later: '1d10' }, PLAYER));
  const attack = seq;
  list.push(ev({ t: 'resolve', attack, outcome: 'hit', amount: 0 }));
  list.push(ev({ t: 'dmg', attack, target: 'g1', damage: { formula: '1d10', dice: [amount], mod: 0 } }, PLAYER));
  return attack;
}

describe('taking back the own last action (S1)', () => {
  it('heals the damage back and frees the action', () => {
    const list = fight();
    const attack = fireBolt(list, 5);
    let state = deriveState(list, authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.hp?.hp).toBe(2);
    expect(lastAction(state, own)?.seq).toBe(attack);
    list.push(ev({ t: 'withdraw', event: attack }, PLAYER));
    state = deriveState(list, authority);
    const goblin = state.combatants.find((item) => item.pid === 'g1')!;
    expect(goblin.hp?.hp).toBe(7);
    expect(state.attacks[0]).toMatchObject({ outcome: 'void', withdrawn: true });
    expect(state.combatants.find((item) => item.pid === 'bram')?.spent).toEqual([]);
    expect(lastAction(state, own)).toBeNull();
    // A late damage roll for it no longer counts
    list.push(ev({ t: 'dmg', attack, target: 'g1', damage: { formula: '1d10', dice: [9], mod: 0 } }, PLAYER));
    expect(deriveState(list, authority).accepted).not.toContain(seq);
  });

  it('remembers what a standard action of a trait spent, so taking it back returns the use', () => {
    const list = fight();
    const paid = { kind: 'use' as const, key: 'grant:orc.adrenaline-rush', count: 1 };
    list.push(ev({ t: 'act', pid: 'bram', action: 'dash', cost: 'bonus', paid }, PLAYER));
    expect(lastAction(deriveState(list, authority), own)?.paid).toEqual(paid);
  });

  it('takes back only the last action, one after the other', () => {
    const list = fight();
    const first = fireBolt(list, 2);
    list.push(ev({ t: 'act', pid: 'bram', action: 'dodge', cost: 'bonus' }, PLAYER));
    const dodge = seq;
    list.push(ev({ t: 'withdraw', event: first }, PLAYER));
    let state = deriveState(list, authority);
    expect(state.accepted).not.toContain(seq);
    list.push(ev({ t: 'withdraw', event: dodge }, PLAYER));
    state = deriveState(list, authority);
    expect(state.acts).toEqual([]);
    const bram = state.combatants.find((item) => item.pid === 'bram')!;
    expect(bram.dodging).toBe(false);
    expect(bram.spent).toEqual(['action']);
    expect(lastAction(state, own)?.seq).toBe(first);
  });

  it('refuses other players, DM-sent actions, ended turns and DM corrections', () => {
    const list = fight();
    const attack = fireBolt(list, 4);
    // Another player
    list.push(ev({ t: 'withdraw', event: attack }, OTHER));
    expect(deriveState(list, authority).accepted).not.toContain(seq);
    // After the turn ended
    const later = [...list, ev({ t: 'turn', pid: 'g1', round: 1 }), ev({ t: 'withdraw', event: attack }, PLAYER)];
    expect(deriveState(later, authority).accepted).not.toContain(seq);
    expect(lastAction(deriveState(later.slice(0, -1), authority), own)).toBeNull();
    // After a DM correction
    const corrected = fight();
    const hit = fireBolt(corrected, 4);
    corrected.push(ev({ t: 'resolve', attack: hit, outcome: 'half', amount: 2, override: true }));
    expect(lastAction(deriveState(corrected, authority), own)).toBeNull();
    corrected.push(ev({ t: 'withdraw', event: hit }, PLAYER));
    expect(deriveState(corrected, authority).accepted).not.toContain(seq);
    // An action a DM role sent for Bram is corrected in the log, not taken back
    const byDm = fight();
    byDm.push(ev({ t: 'act', pid: 'bram', action: 'dash' }));
    expect(lastAction(deriveState(byDm, authority), own)).toBeNull();
  });

  it('takes off the condition a failed save gave and ends the concentration it started', () => {
    const list = fight();
    list.push(ev({ t: 'saveact', pid: 'bram', targets: ['g1'], name: 'Hold Person', ability: 'wis', dc: 13, half: false, damage: null, condition: 'paralyzed', conc: true, level: 2, paid: { kind: 'slot', level: 2 } }, PLAYER));
    const act = seq;
    list.push(ev({ t: 'save', act, pid: 'g1', mode: 'normal', dice: [4], mod: 0 }));
    list.push(ev({ t: 'resolve', attack: act, target: 'g1', outcome: 'hit', amount: 0 }), ev({ t: 'cond', pid: 'g1', condition: 'paralyzed', on: true }));
    let state = deriveState(list, authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.conditions).toEqual(['paralyzed']);
    expect(lastAction(state, own)?.paid).toEqual({ kind: 'slot', level: 2 });
    list.push(ev({ t: 'withdraw', event: act }, PLAYER));
    state = deriveState(list, authority);
    expect(state.combatants.find((item) => item.pid === 'g1')?.conditions).toEqual([]);
    expect(state.combatants.find((item) => item.pid === 'bram')?.concentrating).toBe(false);
  });

  it('parses the event and the cost it names', () => {
    expect(parsePublicEvent({ t: 'withdraw', event: 12 })).toEqual({ t: 'withdraw', event: 12 });
    expect(parsePublicEvent({ t: 'withdraw', event: 12, pid: 'bram' })).toBeNull();
    expect(parseActionPaid({ kind: 'slot', level: 3 })).toEqual({ kind: 'slot', level: 3 });
    expect(parseActionPaid({ kind: 'slot', level: 10 })).toBeNull();
    expect(parseActionPaid({ kind: 'pact', level: 1 })).toBeNull();
    expect(parseActionPaid({ kind: 'use', key: 'second-wind', count: 1 })).toEqual({ kind: 'use', key: 'second-wind', count: 1 });
    expect(parseActionPaid({ kind: 'use', key: 'second-wind', count: 0 })).toBeNull();
    // An action whose cost doesn't parse is rejected as a whole
    expect(parsePublicEvent({ t: 'effect', pid: 'bram', targets: [], name: 'Bless', paid: { kind: 'gold' } })).toBeNull();
  });

  it('gives back exactly what the cast spent', () => {
    const limits: PlayLimits = { maxHp: 11, conModifier: 2, slots: [2, 1, 0, 0, 0, 0, 0, 0, 0], pact: { level: 1, count: 1 }, hitDice: [], uses: [{ key: 'charges', name: { en: 'Charges' }, max: 7, recharge: 'long' }], freeCasts: [] };
    const state = { ...emptyPlayState(), spentSlots: [1, 1, 0, 0, 0, 0, 0, 0, 0], spentPact: 1, spentUses: { charges: 3 } };
    const slot = paidForCast({ kind: 'slot', level: 2, left: 0 })!;
    expect(refundPaid(state, limits, slot).spentSlots.slice(0, 2)).toEqual([1, 0]);
    expect(refundPaid(state, limits, paidForCast({ kind: 'pact', level: 1, left: 0 })!).spentPact).toBe(0);
    expect(refundPaid(state, limits, paidForCast({ kind: 'item', key: 'charges', item: 'wand', cost: 2, left: 4, level: 1 })!).spentUses.charges).toBe(1);
    expect(paidForCast({ kind: 'at-will', item: 'ring', level: 1 })).toBeNull();
    // Never below nothing spent
    expect(refundPaid(emptyPlayState(), limits, slot).spentSlots[1]).toBe(0);
  });
});
