import { describe, expect, it } from 'vitest';
import { concealOpponents, playerView, unveilEvent } from '../conceal';
import { describeEncounter } from '../describe';
import { parseDmEvent, parsePublicEvent, type DmEvent, type EncounterEvent, type JoinedCombatant, type PublicEvent, type StatsEntry } from '../events';
import { buildReport } from '../reportState';
import { deriveState } from '../state';
import { summarize } from '../summary';
import { en } from '../../../i18n/en';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-15T10:00:00Z', event });

const launch: JoinedCombatant[] = [
  { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
  { pid: 'w1', name: 'Wolf 1', side: 'enemies', kind: 'monster', image: { srd: 'monster/wolf/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp' } },
  { pid: 'ally', name: 'Guard', side: 'allies', kind: 'npc' },
];
const stats: StatsEntry[] = [{ pid: 'w1', ac: 13, hpMax: 11, initMod: 2 }];

describe('hidden opponents (G7, phase 8)', () => {
  it('moves name and picture of opponents into their DM-only stats', () => {
    const hidden = concealOpponents(launch, stats);
    expect(hidden.combatants).toEqual([launch[0], { pid: 'w1', name: '', side: 'enemies', kind: 'monster', hidden: true }, launch[2]]);
    expect(hidden.stats).toEqual([{ ...stats[0], name: 'Wolf 1', image: { srd: 'monster/wolf/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp' } }]);
    // Every event still parses as readers parse it
    expect(parsePublicEvent({ t: 'join', combatants: hidden.combatants })).not.toBeNull();
    expect(parseDmEvent({ t: 'stats', entries: hidden.stats })).not.toBeNull();
  });

  it('rejects hidden joins that carry a name or picture, and hidden player characters', () => {
    expect(parsePublicEvent({ t: 'join', combatants: [{ pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster', hidden: true }] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ pid: 'w1', name: '', side: 'enemies', kind: 'monster', hidden: true, image: { srd: 'a.webp' } }] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ pid: 'b', name: '', side: 'enemies', kind: 'pc', hidden: true }] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ pid: 'w1', name: '', side: 'enemies', kind: 'monster' }] })).toBeNull();
    expect(parsePublicEvent({ t: 'unveil', pid: 'w1', name: '' })).toBeNull();
    expect(parsePublicEvent({ t: 'unveil', pid: 'w1', name: 'Wolf', extra: 1 })).toBeNull();
    // The kind travels only on hidden opponents, with nothing but its own fog picture
    const hiddenWolf = { pid: 'w1', name: '', side: 'enemies', kind: 'monster', hidden: true };
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...hiddenWolf, creatureType: 'beast', image: { art: 'monster-beast' } }] })).not.toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...hiddenWolf, creatureType: 'beast' }] })).not.toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...hiddenWolf, creatureType: 'beast', image: { art: 'monster-undead' } }] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...hiddenWolf, image: { art: 'monster-beast' } }] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...hiddenWolf, creatureType: 'kraken' }] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster', creatureType: 'beast' }] })).toBeNull();
  });

  it('shows the kind of hidden opponents when the encounter allows it', () => {
    const withSource: StatsEntry[] = [{ ...stats[0], source: 'srd:wolf' }];
    const hidden = concealOpponents(launch, withSource, (source) => (source === 'srd:wolf' ? 'beast' : null));
    expect(hidden.combatants[1]).toEqual({ pid: 'w1', name: '', side: 'enemies', kind: 'monster', hidden: true, creatureType: 'beast', image: { art: 'monster-beast' } });
    expect(parsePublicEvent({ t: 'join', combatants: hidden.combatants })).not.toBeNull();
    // The DM-only entry keeps the real picture
    expect(hidden.stats[0].image).toEqual({ srd: 'monster/wolf/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp' });
  });

  const opening = () => {
    const hidden = concealOpponents(launch, stats);
    return [
      ev({ t: 'start', title: 'Woods' }),
      ev({ t: 'join', combatants: hidden.combatants }),
      ev({ t: 'stats', entries: hidden.stats }, DM, 'gm'),
      ev({ t: 'inits', rolls: [{ pid: 'w1', value: 15, dice: [13], mod: 2 }, { pid: 'ally', value: 3, dice: [3], mod: 0 }] }),
      ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, PLAYER),
    ];
  };

  it('lets DM roles read the name; players see nothing of the opponent', () => {
    const dm = deriveState(opening(), authority);
    expect(dm.combatants.find((item) => item.pid === 'w1')).toMatchObject({ name: 'Wolf 1', hidden: true, image: { srd: 'monster/wolf/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp' } });
    const players = deriveState(opening().filter((entry) => entry.scope === 'all'), authority);
    expect(players.combatants.find((item) => item.pid === 'w1')).toMatchObject({ name: '', hidden: true, image: null });
    expect(playerView(players).combatants.map((item) => item.pid)).toEqual(['bram', 'ally']);
    // In the fight players see it as unknown
    expect(playerView(players, (type) => (type ? `Unknown ${type}` : 'Unknown')).combatants.find((item) => item.pid === 'w1')).toMatchObject({ name: 'Unknown', hidden: true });
  });

  it('keeps opponents unknown for players when the fight is over', () => {
    const over = [...opening(), ev({ t: 'end', result: 'defeat' })];
    const unknown = () => 'Unknown';
    // What reaches players carries no name, and neither do their end screen and the stored report
    const sent = over.filter((entry) => entry.scope === 'all');
    expect(JSON.stringify(sent)).not.toContain('Wolf');
    expect(JSON.stringify(deriveState(sent, authority).combatants)).not.toContain('Wolf');
    for (const state of [deriveState(sent, authority), deriveState(over, authority)]) {
      const view = playerView(state, unknown);
      expect([view.ended, view.result]).toEqual([true, 'defeat']);
      const foes = summarize(view).remaining;
      expect(foes.map((item) => [item.name, item.image])).toEqual([['Unknown', null]]);
      expect(JSON.stringify(buildReport(playerView(state)))).not.toContain('Wolf');
    }
  });

  it('numbers several unknown opponents of one kind in join order', () => {
    const pack: JoinedCombatant[] = ['w1', 'w2', 'z1'].map((pid) => ({ pid, name: pid, side: 'enemies', kind: 'monster' }));
    const hidden = concealOpponents(pack, [
      { pid: 'w1', ac: 13, hpMax: 11, initMod: 2, source: 'srd:wolf' },
      { pid: 'w2', ac: 13, hpMax: 11, initMod: 2, source: 'srd:wolf' },
      { pid: 'z1', ac: 8, hpMax: 15, initMod: -2, source: 'srd:zombie' },
    ], (source) => (source === 'srd:wolf' ? 'beast' : 'undead'));
    const events = [ev({ t: 'start', title: 'Night' }), ev({ t: 'join', combatants: hidden.combatants }), ev({ t: 'inits', rolls: [{ pid: 'w2', value: 18, dice: [16], mod: 2 }, { pid: 'w1', value: 4, dice: [2], mod: 2 }] })];
    const view = playerView(deriveState(events, authority), (type) => (type === 'beast' ? 'Unknown beast' : 'Unknown undead'));
    expect(Object.fromEntries(view.combatants.map((item) => [item.pid, item.name]))).toEqual({ w1: 'Unknown beast 1', w2: 'Unknown beast 2', z1: 'Unknown undead' });
  });

  it('unveils with what DM roles know; only DM roles unveil', () => {
    const dm = deriveState(opening(), authority);
    const unveil = unveilEvent(dm, 'w1');
    expect(unveil).toEqual({ t: 'unveil', pid: 'w1', name: 'Wolf 1', image: { srd: 'monster/wolf/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp' } });
    expect(unveilEvent(dm, 'bram')).toBeNull();
    const publicEvents = opening().filter((entry) => entry.scope === 'all');
    const forged = deriveState([...publicEvents, ev({ t: 'unveil', pid: 'w1', name: 'Puppy' }, PLAYER)], authority);
    expect(forged.combatants.find((item) => item.pid === 'w1')?.hidden).toBe(true);
    const shown = deriveState([...publicEvents, ev(unveil!)], authority);
    expect(shown.combatants.find((item) => item.pid === 'w1')).toMatchObject({ name: 'Wolf 1', hidden: false, image: { srd: 'monster/wolf/01a24f67-bae7-77a8-bb61-c224b3b185b0.webp' } });
    expect(playerView(shown).combatants.map((item) => item.pid)).toContain('w1');
  });

  it('keeps hidden opponents out of the cockpit lines until unveiled', () => {
    const events = opening().filter((entry) => entry.scope === 'all');
    const t = { ...en.cockpitChat.encounter, ...en.fightLines };
    const before = describeEncounter(events, authority, t, {}, {}).map((line) => line.text);
    expect(before.join(' ')).not.toContain('Wolf');
    expect(before).toContain('Joining: Bram, Guard.');
    expect(before).toContain('Initiative: Guard 3.');
    const lines = describeEncounter([...events, ev({ t: 'unveil', pid: 'w1', name: 'Wolf 1' }), ev({ t: 'turn', pid: 'w1', round: 1 })], authority, t, {}, {});
    const after = lines.map((line) => line.text);
    expect(after).toContain('Wolf 1 shows up.');
    // The first turn of a round is the round's divider
    expect(lines.some((line) => line.kind === 'round' && line.round === 1 && line.actor === 'w1' && line.text.includes('Wolf 1'))).toBe(true);
  });

  it('names hidden opponents as unknown in the cockpit lines when asked', () => {
    const events = opening().filter((entry) => entry.scope === 'all');
    const t = { ...en.cockpitChat.encounter, ...en.fightLines };
    const unknown = () => 'Unknown';
    const before = describeEncounter([...events, ev({ t: 'turn', pid: 'w1', round: 1 })], authority, t, {}, {}, {}, {}, {}, unknown).map((line) => line.text);
    expect(before).toContain('Joining: Bram, Unknown, Guard.');
    expect(before.join(' ')).not.toContain('Wolf');
    const after = describeEncounter([...events, ev({ t: 'unveil', pid: 'w1', name: 'Wolf 1' })], authority, t, {}, {}, {}, {}, {}, unknown).map((line) => line.text);
    expect(after).toContain('Wolf 1 shows up.');
  });
});
