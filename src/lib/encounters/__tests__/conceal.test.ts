import { describe, expect, it } from 'vitest';
import { concealOpponents, playerView, unveilEvent } from '../conceal';
import { describeEncounter } from '../describe';
import { parseDmEvent, parsePublicEvent, type DmEvent, type EncounterEvent, type JoinedCombatant, type PublicEvent, type StatsEntry } from '../events';
import { deriveState } from '../state';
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

describe('opponents hidden until their first turn (G7)', () => {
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
    const t = en.cockpitChat.encounter;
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
});
