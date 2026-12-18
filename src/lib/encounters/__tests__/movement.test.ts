import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { turnMovement } from '../movement';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-18T10:00:00Z', event });

const fight = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'b1', name: 'Bandit', side: 'enemies', kind: 'monster' }] }),
    ev({ t: 'inits', rolls: [{ pid: 'bram', value: 15, dice: [14], mod: 1 }, { pid: 'b1', value: 10, dice: [8], mod: 2 }] }),
    ev({ t: 'turn', pid: 'bram', round: 1 }),
  ];
};
const bramOf = (list: EncounterEvent[]) => {
  const state = deriveState(list, authority);
  const bram = state.combatants.find((item) => item.pid === 'bram');
  if (!bram) throw new Error('Bram is missing');
  return { state, bram };
};

describe('movement per turn (G5)', () => {
  it('is the Speed, again for every Dash of the own turn, minus 5 feet per Exhaustion level', () => {
    const list = fight();
    const before = bramOf(list);
    expect(turnMovement(before.state, before.bram, 30)).toBe(30);
    expect(turnMovement(before.state, before.bram, undefined)).toBeNull();
    expect(turnMovement(before.state, before.bram, 30, 2)).toBe(20);
    list.push(ev({ t: 'act', pid: 'bram', action: 'dash' }, PLAYER));
    const dashed = bramOf(list);
    expect(turnMovement(dashed.state, dashed.bram, 30)).toBe(60);
    // Cunning Action: a second Dash as a Bonus Action
    list.push(ev({ t: 'act', pid: 'bram', action: 'dash', cost: 'bonus' }, PLAYER));
    const twice = bramOf(list);
    expect(turnMovement(twice.state, twice.bram, 30)).toBe(90);
    // The next turn starts fresh
    list.push(ev({ t: 'turn', pid: 'b1', round: 1 }), ev({ t: 'turn', pid: 'bram', round: 2 }));
    const next = bramOf(list);
    expect(turnMovement(next.state, next.bram, 30)).toBe(30);
  });

  it('is 0 while a condition sets the Speed to 0', () => {
    const list = fight();
    list.push(ev({ t: 'cond', pid: 'bram', condition: 'grappled', on: true }));
    const grappled = bramOf(list);
    expect(turnMovement(grappled.state, grappled.bram, 30)).toBe(0);
    list.push(ev({ t: 'cond', pid: 'bram', condition: 'grappled', on: false }), ev({ t: 'cond', pid: 'bram', condition: 'prone', on: true }));
    const prone = bramOf(list);
    expect(turnMovement(prone.state, prone.bram, 30)).toBe(30);
  });
});
