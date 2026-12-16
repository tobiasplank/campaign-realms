import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { deriveState, upNext, type Combatant } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-16T10:00:00Z', event });
const own = (item: Combatant) => item.characterId === BRAM;

function fight(): EncounterEvent[] {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({
      t: 'join',
      combatants: [
        { pid: 'g1', name: 'Goblin', side: 'enemies', kind: 'monster' },
        { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
        { pid: 'g2', name: 'Goblin Boss', side: 'enemies', kind: 'monster' },
      ],
    }),
    ev({ t: 'inits', rolls: [{ pid: 'g1', value: 18, dice: [16], mod: 2 }, { pid: 'bram', value: 12, dice: [10], mod: 2 }, { pid: 'g2', value: 5, dice: [3], mod: 2 }] }),
  ];
}

describe("telling a player they're next (S7)", () => {
  it('names the own character during the turn before it', () => {
    const list = fight();
    expect(upNext(deriveState(list, authority), own)).toBeNull();
    list.push(ev({ t: 'turn', pid: 'g1', round: 1 }));
    expect(upNext(deriveState(list, authority), own)?.pid).toBe('bram');
    list.push(ev({ t: 'turn', pid: 'bram', round: 1 }));
    expect(upNext(deriveState(list, authority), own)).toBeNull();
    list.push(ev({ t: 'turn', pid: 'g2', round: 1 }));
    // The round wraps: after the boss comes the goblin, not Bram
    expect(upNext(deriveState(list, authority), own)).toBeNull();
  });

  it('stays quiet for a character that gave up, and after the end', () => {
    const list = fight();
    list.push(ev({ t: 'giveup', pid: 'bram', on: true }, PLAYER), ev({ t: 'turn', pid: 'g1', round: 1 }));
    expect(upNext(deriveState(list, authority), own)).toBeNull();
    list.push(ev({ t: 'giveup', pid: 'bram', on: false }, PLAYER));
    expect(upNext(deriveState(list, authority), own)?.pid).toBe('bram');
    list.push(ev({ t: 'end' }));
    expect(upNext(deriveState(list, authority), own)).toBeNull();
  });
});
