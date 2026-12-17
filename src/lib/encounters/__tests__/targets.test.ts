import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { deriveState } from '../state';
import { actionTargets, lastTargetOf } from '../targets';

const DM = 'dm-user';
const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
let seq = 0;
const ev = (event: PublicEvent | DmEvent): EncounterEvent => ({ seq: ++seq, authorId: DM, scope: 'all', createdAt: '2026-12-16T10:00:00Z', event });
const slash = (pid: string, target: string): PublicEvent => ({ t: 'attack', pid, target, name: 'Scimitar', mode: 'normal', dice: [14], mod: 3, damage: { formula: '1d6+1', dice: [4], mod: 1 } });

const fight = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({
      t: 'join',
      combatants: [
        { pid: 'g1', name: 'Goblin', side: 'enemies', kind: 'monster' },
        { pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster' },
        { pid: 'b1', name: 'Bandit', side: 'players', kind: 'monster' },
      ],
    }),
  ];
};

describe('target choice (S0, B3)', () => {
  it('chooses nothing on its own', () => {
    expect(actionTargets(null, ['g1', 'w1'])).toEqual([]);
  });

  it('keeps only chosen targets that may receive the action', () => {
    expect(actionTargets(['w1', 'gone'], ['g1', 'w1'])).toEqual(['w1']);
  });

  it('offers the actor’s latest target, skipping taken-back actions and defeated targets', () => {
    const list = fight();
    expect(lastTargetOf(deriveState(list, authority), 'b1', ['g1', 'w1'])).toBeNull();
    list.push(ev(slash('b1', 'g1')));
    list.push(ev(slash('b1', 'w1')));
    expect(lastTargetOf(deriveState(list, authority), 'b1', ['g1', 'w1'])).toBe('w1');
    // The DM takes the attack on the wolf back: the goblin was the last real target
    list.push(ev({ t: 'resolve', attack: 4, outcome: 'void', amount: 0 }));
    expect(lastTargetOf(deriveState(list, authority), 'b1', ['g1', 'w1'])).toBe('g1');
    list.push(ev({ t: 'health', pid: 'g1', state: 'defeated' }));
    expect(lastTargetOf(deriveState(list, authority), 'b1', ['g1', 'w1'])).toBeNull();
  });

  it('offers no target outside the pool of the chosen action', () => {
    const list = fight();
    list.push(ev(slash('b1', 'g1')));
    expect(lastTargetOf(deriveState(list, authority), 'b1', ['w1'])).toBeNull();
  });
});
