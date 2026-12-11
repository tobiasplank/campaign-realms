import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { bookNpcBuild, bookNpcStatBlock, npcChanges } from '../npcSync';
import { deriveState } from '../state';
import { emptyPlayState, parsePlayState, type PlayLimits } from '../../play/state';
import { emptyStatBlockPlay, parseNpcStatBlockPlay } from '../../npcs/statBlock';

const DM = 'dm-user';
const PLAYER = 'player-user';
const EDDA = '01a24f67-bae7-77a8-bb61-c224b3b18500';
const HALE = '01a24f67-bae7-77a8-bb61-c224b3b18501';
const ENCOUNTER = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
const limits: PlayLimits = { maxHp: 20, conModifier: 1, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, scope: 'all' | 'gm' = 'all', authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-12T10:00:00Z', event });

const events = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({
      t: 'join',
      combatants: [
        { pid: 'edda', name: 'Edda', side: 'enemies', kind: 'npc' },
        { pid: 'hale', name: 'Hale', side: 'allies', kind: 'npc' },
        { pid: 'b1', name: 'Bandit', side: 'enemies', kind: 'monster' },
      ],
    }),
    ev(
      {
        t: 'stats',
        entries: [
          { pid: 'edda', ac: 15, hpMax: 20, initMod: 2, hp: 18, npcId: EDDA },
          { pid: 'hale', ac: 10, hpMax: 20, initMod: 0, npcId: HALE },
          { pid: 'b1', ac: 12, hpMax: 11, initMod: 1 },
        ],
      },
      'gm',
    ),
    ev({ t: 'hp', pid: 'edda', change: 'temp', amount: 3 }, 'gm'),
    ev({ t: 'hp', pid: 'edda', change: 'damage', amount: 7 }, 'gm'),
    ev({ t: 'hp', pid: 'edda', change: 'max', amount: 30 }, 'gm'),
    ev({ t: 'hp', pid: 'b1', change: 'damage', amount: 4 }, 'gm'),
    ev({ t: 'cond', pid: 'edda', condition: 'prone', on: true }),
    // A player can't hurt an NPC
    ev({ t: 'hp', pid: 'hale', change: 'damage', amount: 5 }, 'gm', PLAYER),
  ];
};

describe('booking encounter changes into NPC play states', () => {
  it('lists the NPCs with changes, leaving out the maximum, monsters and players', () => {
    const derived = deriveState(events(), authority);
    expect([...npcChanges(derived)]).toEqual([[EDDA, 8]]);
    expect(derived.npcEffects.map((effect) => effect.change)).toEqual(['temp', 'damage', 'condition']);
  });

  it('books stat block NPCs once with the companion rules', () => {
    const derived = deriveState(events(), authority);
    const start = { ...emptyStatBlockPlay(), damage: 2, legendaryActions: 1 };
    const first = bookNpcStatBlock(start, 20, ENCOUNTER, derived, EDDA);
    expect(first.booked).toBe(3);
    expect(first.state).toMatchObject({ damage: 6, tempHp: 0, conditions: ['prone'], legendaryActions: 1, encounter: { id: ENCOUNTER, seq: 8 } });
    expect(parseNpcStatBlockPlay(first.state)).toEqual(first.state);
    expect(bookNpcStatBlock(first.state, 20, ENCOUNTER, derived, EDDA).booked).toBe(0);
    expect(bookNpcStatBlock(start, 20, ENCOUNTER, derived, HALE).booked).toBe(0);
  });

  it('books NPCs with class levels with the character rules', () => {
    const derived = deriveState(events(), authority);
    const first = bookNpcBuild({ ...emptyPlayState(), damage: 2 }, limits, ENCOUNTER, derived, EDDA);
    expect(first.booked).toBe(3);
    expect(first.state).toMatchObject({ damage: 6, tempHp: 0, conditions: ['prone'], encounter: { id: ENCOUNTER, seq: 8 } });
    expect(parsePlayState(first.state)).toEqual(first.state);
    // A newer encounter books from its start again
    const other = '01a2425b-785b-7000-8000-0000000000e2';
    expect(bookNpcBuild(first.state, limits, other, derived, EDDA).booked).toBe(3);
  });
});
