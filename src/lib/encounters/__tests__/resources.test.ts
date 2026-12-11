import { describe, expect, it } from 'vitest';
import type { MonsterData } from '../../srd/schema';
import { LEGENDARY_ACTIONS, LEGENDARY_RESISTANCE, parseDmEvent, rollD6, type DmEvent, type EncounterEvent, type PublicEvent, type ResourceEntry } from '../events';
import { deriveState } from '../state';
import { resourcesOf } from '../sources';
import { bookNpcStatBlock } from '../npcSync';
import { emptyStatBlockPlay, parseNpcStatBlockPlay } from '../../npcs/statBlock';

const DM = 'dm-user';
const PLAYER = 'player-user';
const DRAKE = '01a24f67-bae7-77a8-bb61-c224b3b18502';
const ENCOUNTER = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
const BREATH = 'actions:fire breath (recharge 5–6)';

const drake = {
  sections: {
    traits: { entries: [{ name: { en: 'Legendary Resistance (3/Day, or 4/Day in Lair)' }, text: { en: 'If it fails a saving throw, it can succeed instead.' } }] },
    actions: {
      entries: [
        { name: { en: 'Fire Breath (Recharge 5–6)' }, text: { en: 'Dexterity Saving Throw: DC 15.' } },
        { name: { en: 'Blink (2/Day)', de: 'Blinzeln (2-mal täglich)' }, text: { en: 'It teleports.' } },
        { name: { en: 'Bite' }, text: { en: 'Melee Attack Roll: +6.' } },
      ],
    },
    legendaryActions: {
      intro: { en: '*Legendary Action Uses: 3 (4 in Lair).*' },
      entries: [{ name: { en: 'Tail' }, text: { en: 'It makes a tail attack.' } }],
    },
  },
} as unknown as MonsterData;

describe('resources of a stat block', () => {
  it('lists legendary counters and limited entries with spent uses', () => {
    const resources = resourcesOf(drake, 'de', { legendaryActions: 5, legendaryResistances: 1, used: { [BREATH]: 1 } });
    expect(resources).toEqual([
      { key: LEGENDARY_ACTIONS, max: 3, reset: 'turn', spent: 3 },
      { key: LEGENDARY_RESISTANCE, max: 3, reset: 'day', spent: 1 },
      { key: BREATH, name: 'Fire Breath (Recharge 5–6)', max: 1, reset: 'recharge', min: 5, spent: 1 },
      { key: 'actions:blink (2/day)', name: 'Blinzeln (2-mal täglich)', max: 2, reset: 'day' },
    ]);
    expect(resourcesOf(drake, 'en', { inLair: true })[0].max).toBe(4);
  });
});

describe('resource events', () => {
  it('parses use and recharge events', () => {
    expect(parseDmEvent({ t: 'use', pid: 'd', key: BREATH, delta: 1 })).not.toBeNull();
    expect(parseDmEvent({ t: 'use', pid: 'd', key: BREATH, delta: 2 })).toBeNull();
    expect(parseDmEvent({ t: 'recharge', pid: 'd', key: BREATH, die: 6 })).not.toBeNull();
    expect(parseDmEvent({ t: 'recharge', pid: 'd', key: BREATH, die: 7 })).toBeNull();
    for (let i = 0; i < 50; i++) expect(rollD6()).toBeGreaterThanOrEqual(1);
  });
});

describe('tracking resources', () => {
  let seq = 0;
  const ev = (event: PublicEvent | DmEvent, scope: 'all' | 'gm' = 'all', authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-12T10:00:00Z', event });
  const resources: ResourceEntry[] = resourcesOf(drake, 'en');
  const opening = (): EncounterEvent[] => {
    seq = 0;
    return [
      ev({ t: 'start', title: 'Lair' }),
      ev({ t: 'join', combatants: [{ pid: 'd', name: 'Drake', side: 'enemies', kind: 'npc' }, { pid: 'b', name: 'Bandit', side: 'enemies', kind: 'monster' }] }),
      ev({ t: 'stats', entries: [{ pid: 'd', ac: 15, hpMax: 50, initMod: 0, npcId: DRAKE, resources }, { pid: 'b', ac: 12, hpMax: 11, initMod: 1 }] }, 'gm'),
      ev({ t: 'inits', rolls: [{ pid: 'd', value: 15, dice: [15], mod: 0 }, { pid: 'b', value: 10, dice: [9], mod: 1 }] }),
      ev({ t: 'turn', pid: 'd', round: 1 }),
    ];
  };

  it('spends uses within limits; players change nothing', () => {
    const events = [
      ...opening(),
      ev({ t: 'use', pid: 'd', key: BREATH, delta: 1 }, 'gm'),
      ev({ t: 'use', pid: 'd', key: BREATH, delta: 1 }, 'gm'),
      ev({ t: 'use', pid: 'd', key: LEGENDARY_RESISTANCE, delta: -1 }, 'gm'),
      ev({ t: 'use', pid: 'd', key: LEGENDARY_ACTIONS, delta: 1 }, 'gm', PLAYER),
    ];
    const drakeState = deriveState(events, authority).combatants.find((item) => item.pid === 'd')!;
    expect(drakeState.resources.map((resource) => resource.spent)).toEqual([0, 0, 1, 0]);
  });

  it('returns legendary actions at the start of the turn and asks for Recharge rolls', () => {
    const base = [
      ...opening(),
      ev({ t: 'use', pid: 'd', key: BREATH, delta: 1 }, 'gm'),
      ev({ t: 'turn', pid: 'b', round: 1 }),
      ev({ t: 'use', pid: 'd', key: LEGENDARY_ACTIONS, delta: 1 }, 'gm'),
      ev({ t: 'use', pid: 'd', key: LEGENDARY_ACTIONS, delta: 1 }, 'gm'),
      ev({ t: 'turn', pid: 'd', round: 2 }),
    ];
    const due = deriveState(base, authority);
    const before = due.combatants.find((item) => item.pid === 'd')!;
    expect(before.resources.find((resource) => resource.key === LEGENDARY_ACTIONS)).toMatchObject({ spent: 0, due: false });
    expect(before.resources.find((resource) => resource.key === BREATH)).toMatchObject({ spent: 1, due: true });

    const failed = deriveState([...base, ev({ t: 'recharge', pid: 'd', key: BREATH, die: 4 }, 'gm')], authority);
    expect(failed.combatants[0].resources.find((resource) => resource.key === BREATH)).toMatchObject({ spent: 1, due: false });
    const regained = deriveState([...base, ev({ t: 'recharge', pid: 'd', key: BREATH, die: 5 }, 'gm')], authority);
    expect(regained.combatants[0].resources.find((resource) => resource.key === BREATH)).toMatchObject({ spent: 0, due: false });
    expect(regained.npcEffects.filter((effect) => effect.change === 'spent').map((effect) => effect.change === 'spent' && [effect.key, effect.spent])).toEqual([
      [BREATH, 1],
      [LEGENDARY_ACTIONS, 1],
      [LEGENDARY_ACTIONS, 2],
      [LEGENDARY_ACTIONS, 0],
      [BREATH, 0],
    ]);
  });

  it('books spent uses into the NPC play state', () => {
    const events = [
      ...opening(),
      ev({ t: 'use', pid: 'd', key: BREATH, delta: 1 }, 'gm'),
      ev({ t: 'use', pid: 'd', key: LEGENDARY_RESISTANCE, delta: 1 }, 'gm'),
      ev({ t: 'turn', pid: 'b', round: 1 }),
      ev({ t: 'use', pid: 'd', key: LEGENDARY_ACTIONS, delta: 1 }, 'gm'),
    ];
    const booked = bookNpcStatBlock(emptyStatBlockPlay(), 50, ENCOUNTER, deriveState(events, authority), DRAKE);
    expect(booked.booked).toBe(3);
    expect(booked.state).toMatchObject({ legendaryActions: 1, legendaryResistances: 1, used: { [BREATH]: 1 } });
    expect(parseNpcStatBlockPlay(booked.state)).toEqual(booked.state);
  });
});
