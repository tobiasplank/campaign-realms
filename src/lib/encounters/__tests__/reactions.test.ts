import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { lastRecordSeq, reactionTriggers } from '../reactions';
import { deriveState, type Combatant } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-15T10:00:00Z', event });
const own = (item: Combatant) => item.characterId === BRAM;

const fight = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'b1', name: 'Bandit', side: 'enemies', kind: 'monster' }] }),
    ev({ t: 'inits', rolls: [{ pid: 'b1', value: 15, dice: [14], mod: 1 }, { pid: 'bram', value: 10, dice: [8], mod: 2 }] }),
    ev({ t: 'turn', pid: 'b1', round: 1 }),
  ];
};
const slash = (pid: string, target: string): PublicEvent => ({ t: 'attack', pid, target, name: 'Scimitar', mode: 'normal', dice: [14], mod: 3, damage: { formula: '1d6+1', dice: [4], mod: 1 } });

describe('reaction prompts (G5)', () => {
  it('asks the owner when its character is attacked or must save, once per character', () => {
    const list = fight();
    list.push(ev(slash('b1', 'bram')));
    list.push(ev({ t: 'saveact', pid: 'b1', targets: ['bram'], name: 'Sand Throw', ability: 'dex', dc: 12, half: false, damage: null }));
    const triggers = reactionTriggers(deriveState(list, authority), own, 0);
    expect(triggers).toEqual([{ key: '6:bram', seq: 6, target: 'bram', actor: 'b1', name: 'Sand Throw', kind: 'save' }]);
  });

  it('asks nothing for what happened before the reader came, for own actions, taken back attacks or a spent Reaction', () => {
    const list = fight();
    list.push(ev(slash('b1', 'bram')));
    const before = deriveState(list, authority);
    expect(reactionTriggers(before, own, lastRecordSeq(before))).toEqual([]);
    // The DM takes it back
    list.push(ev({ t: 'resolve', attack: 5, outcome: 'void', amount: 0 }));
    expect(reactionTriggers(deriveState(list, authority), own, 0)).toEqual([]);
    // Bram attacks the bandit: nothing to react to for the player
    list.push(ev(slash('bram', 'b1'), PLAYER));
    expect(reactionTriggers(deriveState(list, authority), own, 0)).toEqual([]);
    // A new attack, but Bram already used his Reaction (the slash above was outside his turn)
    list.push(ev(slash('b1', 'bram')));
    expect(deriveState(list, authority).combatants.find((item) => item.pid === 'bram')?.spent).toEqual(['reaction']);
    expect(reactionTriggers(deriveState(list, authority), own, 0)).toEqual([]);
  });

  it('asks nothing once the fight ended or the character fell', () => {
    const list = fight();
    list.push(ev(slash('b1', 'bram')));
    list.push(ev({ t: 'health', pid: 'bram', state: 'defeated' }));
    expect(reactionTriggers(deriveState(list, authority), own, 0)).toEqual([]);
    const ended = fight();
    ended.push(ev(slash('b1', 'bram')));
    ended.push(ev({ t: 'end' }));
    expect(reactionTriggers(deriveState(ended, authority), own, 0)).toEqual([]);
  });
});
