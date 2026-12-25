import { describe, expect, it } from 'vitest';
import { parsePublicEvent, parseEventBody, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { closePursuitRound, deriveState, pursuitExhaustion, pursuitSide, pursuitSpeedBonus } from '../state';
import { bookNpcBuild, bookNpcStatBlock } from '../npcSync';
import { exhaustedSpeed, isChase, leadChange, monsterChase, skillBonus, strainDc, type ChaseValues } from '../pursuit';
import { rollTrinket } from '../trinketRoll';
import { trinketOf, TRINKETS } from '../trinkets';
import { parseEncounterSettings } from '../settings';
import { bookEncounterChanges } from '../pcSync';
import { emptyPlayState } from '../../play/state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-13T10:00:00Z', event });
const chase = { run: 3, stealth: 4, perception: 12, speed: 30, conSave: 1 };

const opening = (): EncounterEvent[] => [
  ev({ t: 'start', title: 'Alley' }),
  ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'g1', name: 'Goblin', side: 'enemies', kind: 'monster' }, { pid: 'cat', name: 'Cat', side: 'neutral', kind: 'monster' }] }),
  ev({ t: 'stats', entries: [{ pid: 'g1', ac: 12, hpMax: 7, initMod: 2, chase }] }, DM, 'gm'),
  ev({ t: 'chase', quarry: 'players', lead: 3, strainFrom: 2 }),
];
const move = (pid: string, round: number, kind: 'run' | 'hide' | 'obstacle', die: number, mod: number, author = DM, con?: number) =>
  ev({ t: 'move', pid, round, move: kind, mode: 'normal', dice: [die], mod, ...(con !== undefined ? { con: { dice: [con], mod: 0 } } : {}) }, author);

describe('pursuit rules', () => {
  it('moves the lead by the difference and raises the strain DC each round', () => {
    expect([leadChange(7), leadChange(2), leadChange(0), leadChange(-1), leadChange(-5)]).toEqual([2, 1, 0, -1, -2]);
    expect(strainDc(3, 4)).toBeNull();
    expect([strainDc(4, 4), strainDc(6, 4)]).toEqual([11, 13]);
  });

  it('reads pursuit values from a stat block', () => {
    const goblin = { abilities: { str: { score: 8 }, dex: { score: 15 }, con: { score: 10, save: 0 } }, details: { skills: { en: 'Stealth +6' } }, passivePerception: 9, speed: { walk: 30 } };
    expect(monsterChase(goblin)).toEqual({ run: 2, stealth: 6, perception: 9, speed: 30, conSave: 0, mods: { str: -1, dex: 2, con: 0 }, skills: { stealth: 6 } });
    expect(monsterChase({})).toBeNull();
  });

  it('knows what a creature adds to any skill check', () => {
    const block = { abilities: { str: { score: 14 }, dex: { score: 12 }, wis: { score: 8 } }, details: { skills: { en: 'Athletics +4, Sleight of Hand +3' } }, passivePerception: 9 };
    const body = monsterChase(block);
    expect(isChase(body)).toBe(true);
    expect((['athletics', 'acrobatics', 'sleight-of-hand', 'survival'] as const).map((skill) => skillBonus(body, skill))).toEqual([4, 1, 3, -1]);
    // Fights from before know only the values of a run
    const old: ChaseValues = { run: 3, stealth: 5, perception: 13, speed: 30, conSave: 0 };
    expect((['athletics', 'stealth', 'perception', 'survival'] as const).map((skill) => skillBonus(old, skill))).toEqual([3, 5, 3, 0]);
    expect(isChase({ ...old, skills: { flying: 2 } })).toBe(false);
    expect(isChase({ ...old, mods: { str: 40 } })).toBe(false);
  });

  it('parses the events strictly', () => {
    expect(parsePublicEvent({ t: 'chase', quarry: 'players', lead: 2, strainFrom: 4 })).toEqual({ t: 'chase', quarry: 'players', lead: 2, strainFrom: 4 });
    expect(parsePublicEvent({ t: 'chase', quarry: 'players', lead: 0, strainFrom: 4 })).toBeNull();
    expect(parsePublicEvent({ t: 'move', pid: 'bram', round: 1, move: 'fly', mode: 'normal', dice: [3], mod: 0 })).toBeNull();
    expect(parsePublicEvent({ t: 'move', pid: 'bram', round: 1, move: 'run', mode: 'normal', dice: [3, 4], mod: 0 })).toBeNull();
    expect(parsePublicEvent({ t: 'chaseround', round: 1, lead: 7 })).toBeNull();
    expect(parseEventBody({ t: 'stats', entries: [{ pid: 'g1', ac: 12, hpMax: 7, initMod: 2, chase: { ...chase, speed: -1 } }] }, 'gm')).toBeNull();
  });
});

describe('a pursuit in the encounter', () => {
  it('takes one move per combatant and round; neutral figures and strangers stay out', () => {
    const base = opening();
    const state = deriveState([...base, move('bram', 1, 'run', 10, 3, 'intruder'), move('cat', 1, 'run', 10, 0), move('bram', 1, 'run', 12, 3, PLAYER), move('bram', 1, 'run', 20, 3, PLAYER), move('g1', 2, 'run', 5, 3)], authority);
    expect(state.pursuit?.moves).toHaveLength(1);
    expect(state.pursuit?.moves[0]).toMatchObject({ pid: 'bram', total: 15 });
    expect(pursuitSide(state, state.combatants.find((item) => item.pid === 'cat')!)).toBeNull();
    expect(state.combatants.find((item) => item.pid === 'g1')?.chase).toEqual(chase);
  });

  it('closes rounds: better runs gain lead, an obstacle blocks, hiding escapes against the best perception', () => {
    let events = [...opening(), move('bram', 1, 'run', 18, 3, PLAYER), move('g1', 1, 'run', 5, 3)];
    let state = deriveState(events, authority);
    // 21 against 8: two steps
    expect(closePursuitRound(state)).toEqual({ lead: 5, hidden: false });
    events = [...opening(), move('bram', 1, 'obstacle', 12, 3, PLAYER), move('g1', 1, 'run', 10, 3)];
    state = deriveState([...events, ev({ t: 'chaseround', round: 1, lead: 2 })], authority);
    expect(state.pursuit).toMatchObject({ round: 2, lead: 2, obstacle: 15, moves: [] });
    // 14 is below the obstacle: the goblin's run doesn't count
    state = deriveState([...events, ev({ t: 'chaseround', round: 1, lead: 2 }), move('bram', 2, 'run', 1, 3, PLAYER, 15), move('g1', 2, 'run', 11, 3, DM, 15)], authority);
    expect(closePursuitRound(state)?.lead).toBe(3);
    // Hiding: 4 + 8 = 12 meets the goblin's passive Perception 12
    state = deriveState([...opening(), move('bram', 1, 'hide', 8, 4, PLAYER)], authority);
    expect(closePursuitRound(state)?.hidden).toBe(true);
    state = deriveState([...opening(), ev({ t: 'chaseround', round: 1, lead: 6 })], authority);
    expect(state.pursuit?.outcome).toBe('escaped');
    expect(deriveState([...opening(), ev({ t: 'chaseround', round: 1, lead: 0 })], authority).pursuit?.outcome).toBe('caught');
    expect(deriveState([...opening(), ev({ t: 'chaseround', round: 1, lead: 2 }, PLAYER)], authority).pursuit?.round).toBe(1);
    expect(deriveState([...opening(), ev({ t: 'chaseoff' })], authority).pursuit).toBeNull();
  });

  it('gives Exhaustion on a failed strain save and books it into the sheet', () => {
    const events = [...opening(), ev({ t: 'chaseround', round: 1, lead: 3 }), move('bram', 2, 'run', 10, 3, PLAYER, 4)];
    const state = deriveState(events, authority);
    expect(state.pursuit?.moves[0].strain).toEqual({ total: 4, dc: 11, failed: true });
    expect(state.pursuit?.exhaustion.bram).toBe(1);
    const booked = bookEncounterChanges(emptyPlayState(), { maxHp: 10, hitDice: [] } as never, 'enc', events, authority, BRAM);
    expect(booked.booked).toBe(1);
    expect(booked.state.exhaustion).toBe(1);
  });
});

describe('speed and Exhaustion in a pursuit', () => {
  const NPC = '01a24f67-bae7-77a8-bb61-c224b3b18500';
  const withNpc = (npcChase: ChaseValues): EncounterEvent[] => [
    ev({ t: 'start', title: 'Road' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' }, { pid: 'hale', name: 'Hale', side: 'enemies', kind: 'npc' }] }),
    ev({ t: 'stats', entries: [{ pid: 'wolf', ac: 13, hpMax: 11, initMod: 2, chase: { ...chase, speed: 50 } }, { pid: 'hale', ac: 12, hpMax: 20, initMod: 0, npcId: NPC, chase: npcChase }] }, DM, 'gm'),
    ev({ t: 'chase', quarry: 'players', lead: 2, strainFrom: 2 }),
  ];

  it('adds 1 per 10 feet above the slowest mover of the other side, after Exhaustion', () => {
    expect(exhaustedSpeed(30, 2)).toBe(20);
    const events = [...withNpc({ ...chase, speed: 30, exhaustion: 2 }), ev({ t: 'move', pid: 'bram', round: 1, move: 'run', mode: 'normal', dice: [10], mod: 0, speed: 25 }, PLAYER)];
    const state = deriveState(events, authority);
    // Wolf 50 against Bram 25; Hale 30 minus 10 for Exhaustion 2 is the slowest pursuer
    expect(pursuitSpeedBonus(state, 'wolf')).toBe(2);
    expect(pursuitSpeedBonus(state, 'bram')).toBe(0);
    expect(pursuitSpeedBonus(state, 'hale')).toBe(0);
    expect(pursuitExhaustion(state, state.combatants.find((item) => item.pid === 'hale')!)).toBe(2);
    // Wolf rolls 10 like Bram, the speed bonus wins the round for the pursuers
    const after = deriveState([...events, ev({ t: 'move', pid: 'wolf', round: 1, move: 'run', mode: 'normal', dice: [8], mod: 2 })], authority);
    expect(closePursuitRound(after)?.lead).toBe(1);
  });

  it('accepts Exhaustion before the encounter in the stats only from 1 to 6', () => {
    expect(isChase({ ...chase, exhaustion: 3 })).toBe(true);
    expect(isChase({ ...chase, exhaustion: 0 })).toBe(false);
  });

  it('books a failed strain save into NPCs with class levels, not into stat blocks', () => {
    const events = [...withNpc(chase), ev({ t: 'chaseround', round: 1, lead: 2 }), ev({ t: 'move', pid: 'hale', round: 2, move: 'run', mode: 'normal', dice: [5], mod: 0, con: { dice: [2], mod: 0 } })];
    const state = deriveState(events, authority);
    expect(state.npcEffects).toEqual([expect.objectContaining({ pid: 'hale', change: 'exhaustion' })]);
    const build = bookNpcBuild(emptyPlayState(), { maxHp: 20, hitDice: [] } as never, 'enc', state, NPC);
    expect(build.state.exhaustion).toBe(1);
    const block = bookNpcStatBlock({} as never, 20, 'enc', state, NPC);
    expect(block.booked).toBe(1);
    expect(block.state).toEqual({ encounter: { id: 'enc', seq: expect.any(Number) } });
  });
});

describe('trinkets and module options', () => {
  it('has the whole d100 table and gives a trinket in one of four fights', () => {
    expect(TRINKETS).toHaveLength(100);
    expect(trinketOf(48)?.name.de).toContain('Uhrwerk-Goldfisch');
    expect(rollTrinket(() => 0.3)).toBeNull();
    const values = [0.1, 0.995];
    expect(rollTrinket(() => values.shift()!)).toBe(100);
  });

  it('reads the default loot mode', () => {
    expect(parseEncounterSettings({ encounters: { lootMode: 'semi' } })).toEqual({ lootMode: 'semi', reactionSeconds: 15, history: 'all', hiddenRolls: false });
    expect(parseEncounterSettings({ encounters: { lootMode: 'lots' } })).toEqual({ lootMode: 'auto', reactionSeconds: 15, history: 'all', hiddenRolls: false });
    expect(parseEncounterSettings(null)).toEqual({ lootMode: 'auto', reactionSeconds: 15, history: 'all', hiddenRolls: false });
  });

  it('reads the reaction time, 15 seconds unless set to one of the choices (G5)', () => {
    expect(parseEncounterSettings({ encounters: { lootMode: 'auto', reactionSeconds: 30 } })).toEqual({ lootMode: 'auto', reactionSeconds: 30, history: 'all', hiddenRolls: false });
    expect(parseEncounterSettings({ encounters: { reactionSeconds: 0 } })).toEqual({ lootMode: 'auto', reactionSeconds: 0, history: 'all', hiddenRolls: false });
    expect(parseEncounterSettings({ encounters: { reactionSeconds: 17 } }).reactionSeconds).toBe(15);
    expect(parseEncounterSettings({ encounters: { reactionSeconds: '30' } }).reactionSeconds).toBe(15);
  });

  it('reads how many fight reports stay, all unless set to one of the choices (S1b)', () => {
    expect(parseEncounterSettings({ encounters: { history: 25 } }).history).toBe(25);
    expect(parseEncounterSettings({ encounters: { history: 0 } }).history).toBe(0);
    expect(parseEncounterSettings({ encounters: { history: 7 } }).history).toBe('all');
    expect(parseEncounterSettings({ encounters: { history: '25' } }).history).toBe('all');
  });

  it('keeps hidden DM rolls off unless switched on (S3)', () => {
    expect(parseEncounterSettings({ encounters: { hiddenRolls: true } }).hiddenRolls).toBe(true);
    expect(parseEncounterSettings({ encounters: { hiddenRolls: 'true' } }).hiddenRolls).toBe(false);
    expect(parseEncounterSettings({ encounters: {} }).hiddenRolls).toBe(false);
  });
});
