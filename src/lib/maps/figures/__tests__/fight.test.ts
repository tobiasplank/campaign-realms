import { describe, expect, it } from 'vitest';
import { concealOpponents, playerView } from '../../../encounters/conceal';
import type { DmEvent, EncounterEvent, JoinedCombatant, PublicEvent, StatsEntry } from '../../../encounters/events';
import { DEFAULT_PURSUIT_RULES, roundRules } from '../../../encounters/pursuitRules';
import { trackDecided } from '../../../encounters/pursuitState';
import { deriveState } from '../../../encounters/state';
import { fighterOf, fightOnMap, type FightsOnMap } from '../fight';
import { boardTokens, copyTokens } from '../token';

const [DM, PLAYER, OTHER] = ['dm-user', 'player-user', 'other-user'];
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b9';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER], [MIRA, OTHER]]) };
const SECRET = 'Vermummter Graf';
const PICTURE = 'monster/noble/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp';
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-27T10:00:00Z', event });

const people: JoinedCombatant[] = [
  { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
  { pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA },
  { pid: 'g1', name: 'Goblin 1', side: 'enemies', kind: 'monster' },
];
const count: JoinedCombatant = { pid: 'graf', name: SECRET, side: 'enemies', kind: 'npc', image: { srd: PICTURE } };
const stats: StatsEntry[] = [{ pid: 'g1', ac: 15, hpMax: 10, initMod: 2 }, { pid: 'graf', ac: 17, hpMax: 77, initMod: 1 }];

function events(): EncounterEvent[] {
  seq = 0;
  const hidden = concealOpponents([count], [stats[1]]);
  return [
    ev({ t: 'start', title: 'Zollfeste' }),
    ev({ t: 'join', combatants: [...people, ...hidden.combatants] }),
    ev({ t: 'stats', entries: [stats[0], ...hidden.stats] }, DM, 'gm'),
    ev({ t: 'inits', rolls: [{ pid: 'bram', value: 18, dice: [17], mod: 1 }, { pid: 'graf', value: 14, dice: [13], mod: 1 }, { pid: 'g1', value: 9, dice: [7], mod: 2 }, { pid: 'mira', value: 4, dice: [4], mod: 0 }] }),
    ev({ t: 'turn', pid: 'bram', round: 1 }),
  ];
}
const unknown = (kind: string | null) => (kind ? `Unbekannt (${kind})` : 'Unbekannt');
/** What a browser holds: events of DM scope only in those of DM roles */
const seenBy = (userId: string, list = events()) => fightOnMap('fight', deriveState(userId === DM ? list : list.filter(({ scope }) => scope === 'all'), authority), { userId, authority, whole: true, unknown });

describe('a fight on a map', () => {
  it('gives the order, whose turn it is and who comes next', () => {
    const fight = seenBy(DM);
    expect(fight.order.map(({ pid, turn }) => [pid, turn])).toEqual([['bram', 'now'], ['graf', 'next'], ['g1', null], ['mira', null]]);
    expect(fight).toMatchObject({ encounter: 'fight', round: 1, running: true, current: { pid: 'bram' } });
  });

  it('tells players nothing of a hidden opponent, not even when the state still holds it', () => {
    expect(seenBy(DM).fighters.get('graf')).toMatchObject({ name: SECRET, hidden: true, image: { srd: PICTURE }, ring: { hp: 77, hpMax: 77 } });
    const held = fightOnMap('fight', deriveState(events(), authority), { userId: PLAYER, authority, whole: true, unknown });
    for (const fight of [seenBy(PLAYER), held]) {
      expect(fight.fighters.get('graf')).toMatchObject({ name: 'Unbekannt', hidden: true, image: null, ring: { parts: 4 } });
      const all = JSON.stringify([fight.order, [...fight.fighters], fight.current]);
      for (const secret of [SECRET, PICTURE, 'hpMax']) expect(all).not.toContain(secret);
    }
  });

  it('says of a hidden opponent only what the page of the fight shows the same player', () => {
    // Everything only DM roles know differs, everything public is the same
    const withSecrets = (name: string, hpMax: number, dealt: number) => {
      const hidden = concealOpponents([{ ...count, name }], [{ ...stats[1], hpMax }]);
      seq = 0;
      return [
        ev({ t: 'start', title: 'Zollfeste' }),
        ev({ t: 'join', combatants: [...people, ...hidden.combatants] }),
        ev({ t: 'stats', entries: [stats[0], ...hidden.stats] }, DM, 'gm'),
        ev({ t: 'inits', rolls: [{ pid: 'bram', value: 18, dice: [17], mod: 1 }, { pid: 'graf', value: 14, dice: [13], mod: 1 }] }),
        ev({ t: 'turn', pid: 'bram', round: 1 }),
        ev({ t: 'hp', pid: 'graf', change: 'damage', amount: dealt }, DM, 'gm'),
        ev({ t: 'health', pid: 'graf', state: 'scratched' }),
        ev({ t: 'cond', pid: 'graf', condition: 'prone', on: true }),
      ];
    };
    const [one, other] = [withSecrets(SECRET, 77, 20), withSecrets('Ein Drache', 300, 5)];
    const shown = (list: EncounterEvent[]) => fightOnMap('fight', deriveState(list, authority), { userId: PLAYER, authority, whole: true, unknown });
    // The events of DM roles are in there on purpose: even then nothing gets through
    expect(shown(one)).toEqual(shown(other));
    const page = playerView(deriveState(one.filter(({ scope }) => scope === 'all'), authority), unknown);
    expect(shown(one).order.map(({ pid, name, health }) => [pid, name, health])).toEqual(page.combatants.map(({ pid, name, health, kind }) => [pid, name, kind === 'pc' ? null : health]));
    expect(shown(one).fighters.get('graf')).toMatchObject({ name: 'Unbekannt', ring: { parts: 3 }, conditions: ['prone'], masked: false });
  });

  it('offers no end of a turn where the page of the fight offers none in a pursuit', () => {
    const runner = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 2 });
    const running = [...events().filter(({ event }) => event.t !== 'turn'), ev({ t: 'pursuit', id: 'h1', quarry: ['g1'], pursuers: ['bram', 'mira'], runners: [runner('g1', 60), runner('bram', 0), runner('mira', 10)], rules: roundRules(DEFAULT_PURSUIT_RULES) }), ev({ t: 'turn', pid: 'bram', round: 1 })];
    expect([DM, PLAYER].map((userId) => seenBy(userId, running).mayEnd)).toEqual([true, true]);
    // The closing step: nobody acts, a DM role says who may get away
    const closing = [...running, ev({ t: 'turn', pid: 'mira', round: 1 }), ev({ t: 'roundend', round: 1, die: 5 })];
    expect(deriveState(closing, authority).track?.closing).toBeTruthy();
    for (const userId of [DM, OTHER]) {
      expect(seenBy(userId, closing)).toMatchObject({ course: 'closing', round: 1, current: null, mayEnd: false });
      expect(seenBy(userId, closing).order.every(({ turn }) => turn === null)).toBe(true);
    }
    const decided = [...running, ev({ t: 'health', pid: 'g1', state: 'defeated' })];
    expect(trackDecided(deriveState(decided, authority))).not.toBeNull();
    expect([DM, PLAYER].map((userId) => seenBy(userId, decided).mayEnd)).toEqual([false, false]);
  });

  it('shows values a DM role revealed to everyone', () => {
    const list = [...events(), ev({ t: 'reveal', pid: 'g1', ac: 15, hp: 7, hpMax: 10 })];
    expect(seenBy(PLAYER, list).fighters.get('g1')?.ring).toEqual({ hp: 7, hpMax: 10, temp: 0 });
    expect(seenBy(PLAYER, [...list, ev({ t: 'hide', pid: 'g1' })]).fighters.get('g1')?.ring).toEqual({ parts: 4 });
  });

  it('calls a hidden one unknown for a DM role without the DM key too', () => {
    const list = events().filter(({ scope }) => scope === 'all');
    expect(fightOnMap('fight', deriveState(list, authority), { userId: DM, authority, whole: true, unknown }).fighters.get('graf')).toMatchObject({ name: 'Unbekannt', masked: true });
  });

  it('says nothing about the course to whoever can read the fight only in part, as its page does', () => {
    const state = deriveState([...events(), ev({ t: 'health', pid: 'g1', state: 'defeated' })], authority);
    const fight = fightOnMap('fight', state, { userId: PLAYER, authority, whole: false, unknown });
    expect(fight).toMatchObject({ course: 'partly', round: 0, current: null, mayEnd: false });
    expect(fight.fighters.get('g1')).toMatchObject({ name: 'Goblin 1', ring: null, health: null, down: false, turn: null, conditions: [] });
  });

  it('keeps the fog picture of a kind players may know', () => {
    const hidden = concealOpponents([{ ...count, kind: 'monster' }], [{ ...stats[1], source: 'srd:zombie' }], () => 'undead');
    const list = [ev({ t: 'start', title: 'Nacht' }), ev({ t: 'join', combatants: hidden.combatants })];
    expect(seenBy(PLAYER, list).fighters.get('graf')).toMatchObject({ name: 'Unbekannt (undead)', image: { art: 'monster-undead' } });
  });

  it('shows opponents to players in four parts and to DM roles in hit points', () => {
    const list = events();
    list.push(ev({ t: 'health', pid: 'g1', state: 'bloodied' }));
    expect(seenBy(PLAYER, list).fighters.get('g1')).toMatchObject({ ring: { parts: 2 }, health: 'bloodied', down: false });
    expect(seenBy(DM, list).fighters.get('g1')?.ring).toHaveProperty('hpMax', 10);
    list.push(ev({ t: 'health', pid: 'g1', state: 'defeated' }));
    expect(seenBy(PLAYER, list).fighters.get('g1')).toMatchObject({ ring: { parts: 0 }, down: true });
  });

  it('lets DM roles and the owner of whoever has the turn end it, nobody else', () => {
    expect([DM, PLAYER, OTHER].map((userId) => seenBy(userId).mayEnd)).toEqual([true, true, false]);
    // Before the first turn there is nothing to end
    const lobby = events().slice(0, 4);
    expect([DM, PLAYER].map((userId) => seenBy(userId, lobby).mayEnd)).toEqual([false, false]);
    expect(seenBy(DM, lobby).order.every(({ turn }) => turn === null)).toBe(true);
  });

  it('finds the fighter behind a character only while the fight runs', () => {
    expect(fighterOf(seenBy(OTHER), MIRA)).toMatchObject({ pid: 'mira', own: true, health: null, ring: null });
    expect(fighterOf(seenBy(OTHER), '01a24f67-bae7-77a8-bb61-c224b3b185ba')).toBeNull();
    const ended = [...events(), ev({ t: 'end' })];
    const fight = seenBy(DM, ended);
    expect(fight).toMatchObject({ running: false, current: null, mayEnd: false });
    expect(fighterOf(fight, MIRA)).toBeNull();
    // Opponents keep their names where they lie
    expect(fight.fighters.get('g1')?.name).toBe('Goblin 1');
  });

  it('gives figures what their fight says, characters only while it runs', () => {
    const cards = { characters: new Map([[MIRA, { id: MIRA, name: 'Mira', own: false }]]), npcs: null };
    const [mira, graf, lost] = [{ kind: 'character', id: MIRA }, { kind: 'fighter', encounter: 'fight', pid: 'graf' }, { kind: 'fighter', encounter: 'deleted', pid: 'graf' }] as const;
    const at = { size: 'medium', x: 0, y: 0 } as const;
    const fights = (userId: string, runs = true): FightsOnMap => {
      const fight = seenBy(userId);
      return { running: runs ? fight : null, known: new Map([['fight', fight]]) };
    };
    const board = boardTokens([mira, graf, lost].map((of, index) => ({ id: `${index}`, spot: 's', of, ...at })), () => true, cards, fights(DM));
    expect(board.map(({ kind, name, fighter }) => [kind, name, fighter?.pid ?? null, fighter?.masked ?? null])).toEqual([['character', 'Mira', 'mira', false], ['fighter', SECRET, 'graf', true], ['fighter', '', null, null]]);
    const copy = (runs: boolean) => copyTokens([mira, graf].map((of) => ({ of, ...at })), { x: 0, y: 0 }, () => true, cards, fights(OTHER, runs)).map(({ name, fighter, movable }) => [name, fighter?.pid ?? null, fighter?.masked ?? null, movable]);
    expect(copy(true)).toEqual([['Mira', 'mira', false, false], ['Unbekannt', 'graf', false, false]]);
    expect(copy(false)).toEqual([['Mira', null, null, false], ['Unbekannt', 'graf', false, false]]);
  });
});
