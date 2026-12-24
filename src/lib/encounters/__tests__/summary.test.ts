import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { rewardXp } from '../reward';
import { deriveState } from '../state';
import { summarize, summaryPainting, type EncounterSummary } from '../summary';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const TAMSIN = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER], [TAMSIN, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-15T10:00:00Z', event });

const fight = (): EncounterEvent[] => [
  ev({ t: 'start', title: 'Bridge' }),
  ev({
    t: 'join',
    combatants: [
      { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
      { pid: 'tamsin', name: 'Tamsin', side: 'players', kind: 'pc', characterId: TAMSIN },
      { pid: 'g1', name: 'Goblin 1', side: 'enemies', kind: 'monster' },
      { pid: 'g2', name: 'Goblin 2', side: 'enemies', kind: 'monster' },
    ],
  }),
  ev({ t: 'inits', rolls: [{ pid: 'g1', value: 15, dice: [14], mod: 1 }, { pid: 'g2', value: 9, dice: [8], mod: 1 }] }),
  ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, PLAYER),
  ev({ t: 'init', pid: 'tamsin', value: 11, dice: [9], mod: 2 }, PLAYER),
  ev({ t: 'turn', pid: 'g1', round: 1 }),
  ev({ t: 'turn', pid: 'bram', round: 2 }),
];

describe('end screen (G7)', () => {
  it('reads the XP of the end event and old end events without it', () => {
    expect(parsePublicEvent({ t: 'end', result: 'victory', xp: 100 })).toEqual({ t: 'end', result: 'victory', xp: 100 });
    expect(parsePublicEvent({ t: 'end', xp: 0 })).toEqual({ t: 'end', xp: 0 });
    expect(parsePublicEvent({ t: 'end' })).toEqual({ t: 'end' });
    expect(parsePublicEvent({ t: 'end', xp: -1 })).toBeNull();
    expect(parsePublicEvent({ t: 'end', xp: 1.5 })).toBeNull();
    expect(parsePublicEvent({ t: 'end', xp: '50' })).toBeNull();
    expect(parsePublicEvent({ t: 'end', loot: [] })).toBeNull();
  });

  it('sums up result, rounds, XP shares, defeated and remaining opponents', () => {
    const events = [
      ...fight(),
      ev({ t: 'health', pid: 'g1', state: 'defeated' }),
      ev({ t: 'giveup', pid: 'tamsin', on: true }, PLAYER),
      ev({ t: 'end', result: 'victory', xp: 101 }),
    ];
    const summary = summarize(deriveState(events, authority));
    expect(summary).toMatchObject({ title: 'Bridge', result: 'victory', rounds: 2, xp: 101 });
    expect(summary.characters.map((item) => [item.combatant.name, item.outcome, item.xp])).toEqual([
      ['Bram', 'standing', 50],
      ['Tamsin', 'gaveUp', 50],
    ]);
    expect(summary.defeated.map((item) => item.pid)).toEqual(['g1']);
    expect(summary.remaining.map((item) => item.pid)).toEqual(['g2']);
    expect(summary.fled).toEqual([]);
  });

  it('leaves the XP open when the end event carries none', () => {
    const summary = summarize(deriveState([...fight(), ev({ t: 'end' })], authority));
    expect(summary.xp).toBeNull();
    expect(summary.characters.every((item) => item.xp === null)).toBe(true);
  });

  it('counts opponents that escaped a pursuit as fled', () => {
    const events = [...fight(), ev({ t: 'chase', quarry: 'opponents', lead: 5, strainFrom: 3 }), ev({ t: 'chaseround', round: 1, lead: 6 }), ev({ t: 'end' })];
    const summary = summarize(deriveState(events, authority));
    expect(summary.fled.map((item) => item.pid)).toEqual(['g1', 'g2']);
    expect(summary.remaining).toEqual([]);
    expect(summary.partyEscaped).toBe(false);
  });

  it('paints the escape of the party, a defeat and a won field', () => {
    const paint = (...tail: (PublicEvent | DmEvent)[]) => summaryPainting(summarize(deriveState([...fight(), ...tail.map((event) => ev(event))], authority)), true);
    expect(paint({ t: 'chase', quarry: 'players', lead: 5, strainFrom: 3 }, { t: 'chaseround', round: 1, lead: 6 }, { t: 'end', result: 'defeat' })).toBe('event-escape');
    expect(paint({ t: 'end', result: 'defeat' })).toBe('event-defeat');
    expect(paint({ t: 'end', result: 'victory' })).toBe('event-victory');
    expect(paint({ t: 'chase', quarry: 'opponents', lead: 5, strainFrom: 3 }, { t: 'chaseround', round: 1, lead: 6 }, { t: 'end' })).toBe('event-victory');
    expect(paint({ t: 'end' })).toBe('event-ended');
  });

  it('shows characters in chains only when their capture is what it ended with', () => {
    const base = summarize(deriveState([...fight(), ev({ t: 'end' })], authority));
    const [bram, tamsin] = base.characters.map((item) => item.combatant);
    const goblin = base.remaining[0]!;
    const ending = (result: EncounterSummary['result'], ...ends: [typeof goblin, 'caught' | 'escaped' | null][]): EncounterSummary => ({
      ...base,
      result,
      chase: ends.map(([combatant, fate]) => ({ combatant, end: { pid: combatant.pid, side: 'quarry', fate } })),
      characters: base.characters.map((item) => ({ ...item, outcome: ends.find(([combatant]) => combatant.pid === item.combatant.pid)?.[1] ?? 'standing' })),
    });
    expect(summaryPainting(ending(null, [bram!, 'caught'], [tamsin!, null]), true)).toBe('event-caught');
    // Without a painted picture the quiet field stays
    expect(summaryPainting(ending(null, [bram!, 'caught']), false)).toBe('event-ended');
    expect(summaryPainting(ending(null, [bram!, 'caught'], [tamsin!, 'escaped']), true)).toBe('event-escape');
    expect(summaryPainting(ending('defeat', [bram!, 'caught'], [tamsin!, 'caught']), true)).toBe('event-caught');
    expect(summaryPainting(ending('defeat', [bram!, 'caught']), true)).toBe('event-defeat');
    expect(summaryPainting(ending('victory', [bram!, 'caught']), true)).toBe('event-victory');
    // The party caught an opponent
    expect(summaryPainting(ending(null, [goblin, 'caught']), true)).toBe('event-ended');
  });
});

describe('XP of a fight', () => {
  const facts = (source: string) => (source === 'srd:goblin' ? { xp: 50, creatureType: 'humanoid', gear: [] } : null);
  const defeated = [{ pid: 'g1', source: 'srd:goblin' }, { pid: 'g2', source: 'srd:goblin' }, { pid: 'x', source: null }];

  it('adds the opponents, prefers group XP and a fixed total', () => {
    expect(rewardXp({ defeated, plan: null, facts })).toBe(100);
    expect(rewardXp({ defeated, plan: { mode: 'auto', groups: [{ pids: ['g1'], xp: 10 }] }, facts })).toBe(60);
    expect(rewardXp({ defeated, plan: { mode: 'auto', groups: [], xp: 7 }, facts })).toBe(7);
  });
});
