/**
 * The running fight on every campaign page (8.1): whose turn, own turn and
 * own next for the reader, nothing once the fight ended.
 */
import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { fightPill } from '../pill';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const OTHER = 'other-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-20T10:00:00Z', event });

function fight(): EncounterEvent[] {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({
      t: 'join',
      combatants: [
        { pid: 'g1', name: 'Goblin', side: 'enemies', kind: 'monster' },
        { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
      ],
    }),
    ev({ t: 'inits', rolls: [{ pid: 'g1', value: 18, dice: [16], mod: 2 }, { pid: 'bram', value: 12, dice: [10], mod: 2 }] }),
  ];
}

describe('fightPill', () => {
  it('names the fight, round and turn, and marks the own character next and on turn', () => {
    const list = fight();
    expect(fightPill(deriveState(list, authority), authority, PLAYER)).toEqual({ title: 'Ambush', round: 0, turnName: null, ownTurn: false, ownNext: false, paused: false });
    list.push(ev({ t: 'turn', pid: 'g1', round: 1 }));
    expect(fightPill(deriveState(list, authority), authority, PLAYER)).toMatchObject({ round: 1, turnName: 'Goblin', ownTurn: false, ownNext: true });
    expect(fightPill(deriveState(list, authority), authority, OTHER)).toMatchObject({ ownTurn: false, ownNext: false });
    list.push(ev({ t: 'turn', pid: 'bram', round: 1 }));
    expect(fightPill(deriveState(list, authority), authority, PLAYER)).toMatchObject({ turnName: 'Bram', ownTurn: true, ownNext: false });
    // While paused nobody acts, whoever's turn it is
    expect(fightPill(deriveState(list, authority), authority, PLAYER, undefined, true)).toMatchObject({ turnName: 'Bram', ownTurn: false, ownNext: false, paused: true });
  });

  it('shows nothing without a fight or after its end', () => {
    expect(fightPill(null, authority, PLAYER)).toBeNull();
    const list = fight();
    list.push(ev({ t: 'end' }));
    expect(fightPill(deriveState(list, authority), authority, DM)).toBeNull();
  });
});
