/** The lines of a fight for the one whose character it is (plan 20261224_plan_address_you.md) */
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { encounterLines } from '../../../components/campaign/cockpit/encounterLines';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const CORA = '01a24f67-bae7-77a8-bb61-c224b3b185b9';

let seq = 0;
const ev = (event: PublicEvent | DmEvent): EncounterEvent => ({ seq: ++seq, authorId: 'dm', scope: 'all', createdAt: '2026-12-24T10:00:00Z', event });
const events = [
  ev({ t: 'start', title: 'Ambush' }),
  ev({
    t: 'join',
    combatants: [
      { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
      { pid: 'cora', name: 'Cora', side: 'players', kind: 'pc', characterId: CORA },
      { pid: 'b1', name: 'Bandit 1', side: 'enemies', kind: 'monster' },
    ],
  }),
  ev({ t: 'inits', rolls: [{ pid: 'bram', value: 14, dice: [12], mod: 2 }, { pid: 'b1', value: 9, dice: [8], mod: 1 }] } as PublicEvent),
  ev({ t: 'attack', pid: 'b1', target: 'bram', name: 'Spear', mode: 'normal', dice: [11], mod: 3, damage: null }),
  ev({ t: 'cond', pid: 'bram', condition: 'prone', on: true } as PublicEvent),
  ev({ t: 'leave', pid: 'bram' }),
];
const linesFor = (userId: string, owners: [string, string][]) => encounterLines({ events, authority: { dmIds: new Set(['dm']), owners: new Map(owners) } } as Parameters<typeof encounterLines>[0], userId, en).map((line) => line.text);

describe('lines of a fight for the reader', () => {
  it('say "you" to the owner of the one character, also about its leaving', () => {
    const lines = linesFor('ann', [[BRAM, 'ann'], [CORA, 'ben']]);
    expect(lines).toContain('You join. Also joining: Cora, Bandit 1.');
    expect(lines).toContain('Bandit 1 attacks you with Spear: 14.');
    expect(lines).toContain('You leave the encounter.');
    expect(lines.join(' ')).not.toContain('Bram');
  });
  it('name everyone for others, for two own characters and for DM roles', () => {
    for (const lines of [linesFor('ben', [[BRAM, 'ann'], [CORA, 'cat']]), linesFor('ann', [[BRAM, 'ann'], [CORA, 'ann']]), linesFor('dm', [[BRAM, 'dm'], [CORA, 'ben']])]) {
      expect(lines).toContain('Bandit 1 attacks Bram with Spear: 14.');
      expect(lines.join(' ')).not.toMatch(/\b[Yy]ou\b/);
    }
  });
});
