import { describe, expect, it } from 'vitest';
import { parseDmEvent, parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { monsterChase, type ChaseValues } from '../pursuit';
import { DEFAULT_PURSUIT_RULES as rules } from '../pursuitRules';
import { defaultRoles, pursuitEvent, runnerBody, speedGap, type PursuitPlan, type PursuitRole } from '../pursuitSetup';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const authority = { dmIds: new Set([DM]), owners: new Map([[MIRA, PLAYER], [BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-24T10:00:00Z', event });
const joined = [
  ev({ t: 'start', title: 'Alley' }),
  ev({ t: 'join', combatants: [
    { pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA },
    { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
    { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' },
    { pid: 'dog', name: 'Dog', side: 'enemies', kind: 'monster' },
    { pid: 'cook', name: 'Cook', side: 'neutral', kind: 'npc' },
  ] }),
];
const rolesAfter = (...events: EncounterEvent[]) => Object.fromEntries(defaultRoles(deriveState([...joined, ...events], authority)));
const chase = (change: Partial<ChaseValues> = {}): ChaseValues => ({ run: 2, stealth: 1, perception: 11, speed: 30, conSave: 2, breath: { proficiency: 2, con: 1 }, ...change });
const nobody = { conditions: [] };
const plan = (change: Partial<PursuitPlan> = {}): PursuitPlan => ({
  id: 'h1',
  roles: new Map<string, PursuitRole>([['mira', 'quarry'], ['guard', 'pursuer'], ['dog', 'pursuer'], ['cook', 'out']]),
  distances: new Map([['guard', 30]]),
  bodies: new Map([['mira', runnerBody(nobody, chase(), rules, 1)], ['guard', runnerBody(nobody, chase(), rules)], ['dog', runnerBody(nobody, chase({ speed: 40 }), rules)]]),
  rules,
  surroundings: 'town',
  ...change,
});

describe('setting up a pursuit', () => {
  it('lets the players flee from their opponents, except who wants to fight beside them', () => {
    expect(rolesAfter()).toEqual({ mira: 'quarry', bram: 'quarry', guard: 'pursuer', dog: 'pursuer', cook: 'out' });
    expect(rolesAfter(ev({ t: 'flee', pid: 'bram', on: false }, PLAYER)).bram).toBe('quarry');
    expect(rolesAfter(ev({ t: 'flee', pid: 'mira', on: true }, PLAYER), ev({ t: 'flee', pid: 'bram', on: false }, PLAYER)).bram).toBe('out');
    expect(rolesAfter(ev({ t: 'health', pid: 'dog', state: 'defeated' })).dog).toBe('out');
  });

  it('leaves out who is not in the fight: announced, still secret or called off', () => {
    const wolf = { name: 'Wolf', side: 'enemies' as const, kind: 'monster' as const };
    const reserve: DmEvent = { t: 'reserve', combatants: [{ ...wolf, pid: 'secret', arrives: 3 }] };
    const events = [
      ...joined,
      ev({ t: 'join', combatants: [{ ...wolf, pid: 'announced', arrives: 3 }, { ...wolf, pid: 'called-off', arrives: 3 }] }),
      ev({ t: 'arrive', pids: ['called-off'], round: null }),
      { seq: ++seq, authorId: DM, scope: 'gm' as const, createdAt: '2026-12-24T10:00:00Z', event: reserve },
    ];
    const state = deriveState(events, authority);
    expect(state.reserve.map(({ item }) => item.pid)).toEqual(['secret']);
    for (const planned of ['players', 'opponents'] as const) {
      const roles = defaultRoles(state, planned);
      expect([roles.get('announced'), roles.get('called-off')]).toEqual(['out', 'out']);
      // Only DM roles know of it, so it is not even offered, and nothing everyone reads names it
      expect(roles.has('secret')).toBe(false);
      const event = pursuitEvent(plan({ roles }))!;
      expect(event.runners.map((runner) => runner.pid).sort()).toEqual(['bram', 'dog', 'guard', 'mira']);
      expect(JSON.stringify(event)).not.toContain('secret');
    }
    // Their wish counts for nobody who is there
    const late = deriveState([...joined, ev({ t: 'flee', pid: 'mira', on: true }, PLAYER), ev({ t: 'flee', pid: 'bram', on: false }, PLAYER), ev({ t: 'arrive', pids: ['mira'], round: 3 })], authority);
    expect(defaultRoles(late).get('bram')).toBe('quarry');
  });

  it('takes along who has come by then, and whom a DM role takes along', () => {
    const come = [ev({ t: 'join', combatants: [{ pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster', arrives: 2 }] }), ev({ t: 'turn', pid: 'guard', round: 1 })];
    expect(rolesAfter(...come).wolf).toBe('out');
    expect(rolesAfter(...come, ev({ t: 'turn', pid: 'guard', round: 2 })).wolf).toBe('pursuer');
    const start = pursuitEvent(plan({ roles: new Map<string, PursuitRole>([['mira', 'quarry'], ['wolf', 'pursuer']]) }))!;
    expect(rolesAfter(...come, ev(start)).wolf).toBe('pursuer');
  });

  it('keeps the roles of a pursuit that runs', () => {
    const start = pursuitEvent(plan({ roles: new Map<string, PursuitRole>([['guard', 'quarry'], ['mira', 'pursuer']]) }))!;
    expect(rolesAfter(ev(start))).toEqual({ mira: 'pursuer', bram: 'out', guard: 'quarry', dog: 'out', cook: 'out' });
  });

  it('reads Speed, free sprints and Exhaustion of a body', () => {
    expect(runnerBody(nobody, chase(), rules)).toEqual({ speed: 30, breath: 3, exhaustion: 0, feet: 30 });
    expect(runnerBody(nobody, chase(), rules, 2)).toEqual({ speed: 30, breath: 3, exhaustion: 2, feet: 20 });
    expect(runnerBody(nobody, chase({ exhaustion: 1 }), rules).feet).toBe(25);
    expect(runnerBody({ conditions: ['grappled'] }, chase(), rules).feet).toBe(0);
    // Nothing known: an ordinary creature
    expect(runnerBody(nobody, null, rules)).toEqual({ speed: 30, breath: 2, exhaustion: 0, feet: 30 });
  });

  it('warns when one side is much faster', () => {
    expect(speedGap(plan())).toEqual({ faster: 'pursuer', quarry: 'mira', pursuer: 'dog' });
    const even = new Map<string, PursuitRole>([['mira', 'quarry'], ['guard', 'pursuer']]);
    expect(speedGap(plan({ roles: even }))).toBeNull();
    expect(speedGap(plan({ roles: even, bodies: new Map([['mira', runnerBody(nobody, chase({ speed: 60 }), rules)]]) }))?.faster).toBe('quarry');
    expect(speedGap(plan({ roles: new Map() }))).toBeNull();
  });

  it('builds an event that every reader accepts', () => {
    const event = pursuitEvent(plan())!;
    expect(parsePublicEvent(event)).toEqual(event);
    expect(event.runners).toEqual([
      { pid: 'mira', at: 0, speed: 30, breath: 3, exhaustion: 1 },
      { pid: 'guard', at: -30, speed: 30, breath: 3 },
      { pid: 'dog', at: -50, speed: 40, breath: 3 },
    ]);
    const { track } = deriveState([...joined, ev(event)], authority);
    expect(track).toMatchObject({ surroundings: 'town', pursuits: [{ quarry: ['mira'], pursuers: ['guard', 'dog'] }] });
    expect(pursuitEvent(plan({ surroundings: null }))).not.toHaveProperty('surroundings');
    expect(parsePublicEvent({ ...event, surroundings: 'space' })).toBeNull();
    expect(pursuitEvent(plan({ roles: new Map([['mira', 'quarry']]) }))).toBeNull();
  });

  it('carries the breath of creatures in their secret values', () => {
    const block = { abilities: { str: { score: 13 }, dex: { score: 12 }, con: { score: 12, save: 1 } }, proficiencyBonus: 2 };
    expect(monsterChase(block)?.breath).toEqual({ proficiency: 2, con: 1 });
    const entry = (breath: unknown) => ({ t: 'stats', entries: [{ pid: 'guard', ac: 16, hpMax: 11, initMod: 1, chase: { ...chase(), breath } }] });
    expect(parseDmEvent(entry({ proficiency: 2, con: -1 }))).not.toBeNull();
    for (const wrong of [{ proficiency: 2 }, { proficiency: 2, con: 1, note: 1 }, { proficiency: '2', con: 1 }, 3]) expect(parseDmEvent(entry(wrong))).toBeNull();
  });
});
