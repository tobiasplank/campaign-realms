import { describe, expect, it } from 'vitest';
import { concealOpponents } from '../conceal';
import { parseEventBody, type DmEvent, type EncounterEvent, type JoinedCombatant, type PublicEvent } from '../events';
import { logActions } from '../fightLog';
import { launchFactions, withoutSides } from '../factionLaunch';
import { factionMarkText, factionNews, mayBeFoe, opposes, relateEvent, relationBetween, revealFaction } from '../factionState';
import { adopt, aligned, becomesOurs, factionOf, freeTone, heirOf, relate, sideFactions, type FactionSource } from '../factionDraft';
import { FACTIONS_MAX, parseFactions, parsePreparedFactions, parseRelations, relationOf, withRelation, type Faction, type PreparedFaction } from '../factions';
import { lobbySections } from '../lobby';
import { buildEncounterPayload, draftOf, ownImages, parseEncounterPayload } from '../prepared';
import { DEFAULT_PURSUIT } from '../pursuit';
import type { EncounterSide } from '../sides';
import { decidedResult, deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
const image = { path: `${BRAM}/${BRAM}.bin`, key: `${'A'.repeat(43)}=`, width: 640, height: 640 };

const ours: Faction = { id: 'ours', name: 'Company', tone: 'moss', symbol: 'shield', side: 'players' };
const wardens: Faction = { id: 'wardens', name: 'Wardens', tone: 'river', symbol: 'trees', side: 'enemies' };
const hand: Faction = { id: 'hand', name: 'Quiet hand', tone: 'plum', symbol: 'moon-star', side: 'enemies' };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, scope: 'all' | 'gm' = 'all', authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-24T10:00:00Z', event });

const combatants: JoinedCombatant[] = [
  { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
  { pid: 'w1', name: 'Warden', side: 'enemies', kind: 'monster' },
  { pid: 'h1', name: 'Spy', side: 'enemies', kind: 'monster', image: { art: 'monster-humanoid' } },
];

/** A fight with our faction, the wardens and the hidden hand */
const opening = (): EncounterEvent[] => {
  const concealed = concealOpponents(combatants, [], undefined, (item) => item.pid === 'h1');
  return [
    ev({ t: 'start', title: 'At the ford' }),
    ev({ t: 'join', combatants: withoutSides(concealed.combatants, new Set(['h1'])) }),
    ev({ t: 'stats', entries: concealed.stats }, 'gm'),
    ev({ t: 'factions', factions: [ours, wardens] }),
    ev({ t: 'belong', faction: 'ours', pids: ['bram'] }),
    ev({ t: 'belong', faction: 'wardens', pids: ['w1'] }),
    ev({ t: 'factions', factions: [hand], relations: [{ a: 'hand', b: 'wardens', relation: 'hostile' }] }, 'gm'),
    ev({ t: 'belong', faction: 'hand', pids: ['h1'] }, 'gm'),
  ];
};
const forPlayers = (events: EncounterEvent[]) => events.filter((item) => item.scope === 'all');
const get = (state: ReturnType<typeof deriveState>, pid: string) => state.combatants.find((item) => item.pid === pid)!;

describe('faction parsers', () => {
  it('reads factions and refuses what does not belong there', () => {
    expect(parsePreparedFactions([ours, { ...hand, image, own: true, showSymbol: true, hidden: true, ref: `world:${BRAM}` }])).toHaveLength(2);
    expect(parsePreparedFactions([wardens])).toBeNull();
    expect(parsePreparedFactions([ours, { ...wardens, side: 'players' }])).toBeNull();
    expect(parsePreparedFactions([ours, ours])).toBeNull();
    expect(parsePreparedFactions([{ ...ours, hidden: true }])).toBeNull();
    expect(parsePreparedFactions([ours, { ...wardens, own: true }])).toBeNull();
    expect(parsePreparedFactions([ours, { ...wardens, extra: 1 }])).toBeNull();
    expect(parsePreparedFactions([ours, { ...wardens, tone: 'neon' }])).toBeNull();
    expect(parsePreparedFactions([ours, { ...wardens, name: 'x'.repeat(61) }])).toBeNull();
    expect(parsePreparedFactions(Array.from({ length: FACTIONS_MAX + 1 }, (_, i) => ({ ...wardens, id: `f${i}`, side: i === 0 ? 'players' : 'enemies' })))).toBeNull();
  });

  it('refuses secret marks and missing names in events', () => {
    expect(parseFactions([wardens])).toEqual([wardens]);
    expect(parseFactions([{ ...wardens, hidden: true }])).toBeNull();
    expect(parseFactions([{ ...wardens, ref: `world:${BRAM}` }])).toBeNull();
    const { name: _name, ...nameless } = wardens;
    expect(parseFactions([nameless])).toBeNull();
  });

  it('reads each relation once', () => {
    expect(parseRelations([{ a: 'x', b: 'y', relation: 'allied' }])).toHaveLength(1);
    expect(parseRelations([{ a: 'x', b: 'y', relation: 'allied' }, { a: 'y', b: 'x', relation: 'hostile' }])).toBeNull();
    expect(parseRelations([{ a: 'x', b: 'x', relation: 'allied' }])).toBeNull();
    expect(parseRelations([{ a: 'x', b: 'y', relation: 'friends' }])).toBeNull();
  });

  it('reads the events in both scopes', () => {
    for (const scope of ['all', 'gm'] as const) {
      const read = (event: unknown) => parseEventBody({ v: 1, event }, scope);
      expect(read({ t: 'factions', factions: [ours, wardens] })).not.toBeNull();
      expect(read({ t: 'belong', faction: 'ours', pids: ['bram'] })).not.toBeNull();
      expect(read({ t: 'belong', faction: 'ours', pids: ['bram', 'bram'] })).toBeNull();
      expect(read({ t: 'belong', faction: 'ours', pids: [] })).toBeNull();
      expect(read({ t: 'relate', a: 'ours', b: 'wardens', relation: 'neutral' })).not.toBeNull();
      expect(read({ t: 'relate', a: 'ours', b: 'ours', relation: 'neutral' })).toBeNull();
      expect(read({ t: 'relate', a: 'ours', b: 'wardens', relation: 'neutral', x: 1 })).toBeNull();
    }
  });
});

describe('relations', () => {
  it('follow the sides until somebody sets them', () => {
    expect(relationOf([], ours, wardens)).toBe('hostile');
    expect(relationOf([], wardens, hand)).toBe('allied');
    expect(relationOf([], ours, { ...hand, side: 'neutral' })).toBe('neutral');
    const set = withRelation([{ a: 'hand', b: 'wardens', relation: 'neutral' }], { a: 'wardens', b: 'hand', relation: 'hostile' });
    expect(set).toHaveLength(1);
    expect(relationOf(set, hand, wardens)).toBe('hostile');
  });
});

describe('factions in the wizard', () => {
  it('turn the sides into factions and keep participants on their side', () => {
    const members: { side: EncounterSide; faction?: string }[] = [{ side: 'players' }, { side: 'allies' }];
    const factions = sideFactions(members);
    expect(factions.map((item) => item.id)).toEqual(['players', 'enemies', 'allies']);
    expect(aligned(factions, members).members.map((item) => item.faction)).toEqual(['players', 'allies']);
    // A side without a faction gets one
    expect(aligned(factions, [{ side: 'neutral' as const }]).factions).toHaveLength(4);
    expect(freeTone(factions)).toBe('gold');
    expect(heirOf(factions, 'allies')?.id).toBe('enemies');
  });

  it('change the side with the relation to ours', () => {
    const factions: PreparedFaction[] = [ours, wardens, hand];
    expect(relate({ factions, relations: [] }, 'wardens', 'ours', 'allied').factions[1].side).toBe('allies');
    const among = relate({ factions, relations: [] }, 'wardens', 'hand', 'hostile');
    expect(among.factions).toBe(factions);
    expect(among.relations).toEqual([{ a: 'wardens', b: 'hand', relation: 'hostile' }]);
  });

  it('are stored, read again and dropped for pursuits', () => {
    const participants = [{ key: 'p1', source: 'srd' as const, ref: 'goblin-warrior', count: 2, side: 'enemies' as const, faction: 'hand' }];
    const draft = { ...draftOf(null), name: 'Ford', participants, factions: [ours, wardens, { ...hand, name: '  ' }], relations: [{ a: 'hand', b: 'wardens', relation: 'hostile' as const }] };
    const payload = buildEncounterPayload(draft)!;
    expect(payload.factions?.[2]).not.toHaveProperty('name');
    expect(factionOf(payload.factions!, payload.participants[0])?.id).toBe('hand');
    expect(parseEncounterPayload(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
    expect(draftOf(payload).relations).toHaveLength(1);
    const chase = buildEncounterPayload({ ...draft, pursuit: DEFAULT_PURSUIT });
    expect(chase).not.toBeNull();
    expect(chase).not.toHaveProperty('factions');
    // A participant or relation of an unknown faction makes the payload unreadable
    expect(parseEncounterPayload({ ...payload, factions: [ours, wardens] })).toBeNull();
  });
});

describe('launching factions', () => {
  const payload = {
    participants: [
      { key: 'a', source: 'pc' as const, ref: BRAM, count: 1, side: 'players' as const },
      { key: 'b', source: 'srd' as const, ref: 'bandit', count: 1, side: 'enemies' as const, faction: 'wardens' },
      { key: 'c', source: 'srd' as const, ref: 'spy', count: 1, side: 'enemies' as const, faction: 'hand' },
    ],
    factions: [{ ...ours, name: undefined }, { ...wardens, image, showSymbol: true as const }, { ...hand, hidden: true as const, image, ref: `world:${BRAM}` }],
    relations: [{ a: 'hand', b: 'wardens', relation: 'hostile' as const }],
  };
  const members = [{ key: 'a', pids: ['bram'] }, { key: 'b', pids: ['w1'] }, { key: 'c', pids: ['h1'] }];

  it('keeps everything about a hidden faction in gm scope', () => {
    const launched = launchFactions(payload, { members }, { players: 'Us', allies: 'Allies', enemies: 'Foes', neutral: 'Neutral' });
    expect([...launched.secret]).toEqual(['h1']);
    const told = JSON.stringify(launched.events.filter((item) => item.scope === 'all'));
    expect(told).not.toContain('hand');
    expect(told).not.toContain('h1');
    expect(told).toContain('"Us"');
    // The symbol is preferred, so the picture isn't sent
    expect(told).not.toContain(image.path);
    expect(launched.events.filter((item) => item.scope === 'gm')).toHaveLength(2);
    for (const { event, scope } of launched.events) expect(parseEventBody(JSON.parse(JSON.stringify({ v: 1, event })), scope)).not.toBeNull();
  });

  it('sends nothing without factions', () => {
    expect(launchFactions({ participants: payload.participants }, { members }, { players: '', allies: '', enemies: '', neutral: '' }).events).toEqual([]);
  });
});

describe('factions in a fight', () => {
  it('show players an unknown neutral until the faction is revealed', () => {
    const events = opening();
    const seen = deriveState(forPlayers(events), authority);
    expect(get(seen, 'h1')).toMatchObject({ side: 'neutral', camp: 'neutral', hidden: true, name: '', faction: null });
    expect(seen.factions.map((item) => item.id)).toEqual(['ours', 'wardens']);
    const known = deriveState(events, authority);
    expect(get(known, 'h1')).toMatchObject({ side: 'enemies', camp: 'foe', name: 'Spy' });
    expect(relationBetween(known, get(known, 'h1'), get(known, 'w1'))).toBe('hostile');

    const revealed = [...events, ...revealFaction(known, 'hand').map((item) => ev(item.event, item.scope))];
    const after = deriveState(forPlayers(revealed), authority);
    expect(get(after, 'h1')).toMatchObject({ camp: 'foe', hidden: false, name: 'Spy' });
    expect(after.relations).toHaveLength(1);
    expect(after.factionMarks).toMatchObject([{ kind: 'reveal', faction: 'hand' }]);
    expect(logActions(after).map((item) => item.kind)).toEqual(['faction']);
    expect(factionMarkText(after, after.factionMarks[0], { hostile: '', neutral: '', allied: '', reveal: 'Seen: {name}' })).toBe('Seen: Quiet hand');
    expect(revealFaction(deriveState(revealed, authority), 'hand')).toEqual([]);
  });

  it('change sides with their relation, and the fight with them', () => {
    const events = opening();
    const start = deriveState(events, authority);
    expect(opposes(start, get(start, 'bram'), get(start, 'w1'))).toBe(true);
    const change = relateEvent(start, 'wardens', 'ours', 'allied');
    expect(change.scope).toBe('all');
    const state = deriveState([...events, ev(change.event)], authority);
    expect(get(state, 'w1').camp).toBe('friend');
    // Loot and Experience Points still go by the base
    expect(get(state, 'w1').side).toBe('enemies');
    expect(opposes(state, get(state, 'bram'), get(state, 'w1'))).toBe(false);
    expect(opposes(state, get(state, 'h1'), get(state, 'w1'))).toBe(true);
    expect(state.factionMarks).toMatchObject([{ kind: 'relation', relation: 'allied', secret: false }]);
    // The hidden hand still stands against the players
    const turn = ev({ t: 'turn', pid: 'bram', round: 1 });
    expect(decidedResult(deriveState([...events, ev(change.event), turn], authority))).toBeNull();
    const peace = deriveState([...events, turn, ev(change.event), ev(relateEvent(state, 'hand', 'ours', 'neutral').event, 'gm')], authority);
    expect(decidedResult(peace)).toBe('victory');
  });

  it('keeps relations of hidden factions with the DM roles', () => {
    const state = deriveState(opening(), authority);
    expect(relateEvent(state, 'hand', 'ours', 'neutral').scope).toBe('gm');
  });

  it('ignores faction events of players', () => {
    const state = deriveState([...opening(), ev({ t: 'relate', a: 'ours', b: 'wardens', relation: 'allied' }, 'all', PLAYER), ev({ t: 'belong', faction: 'ours', pids: ['w1'] }, 'all', PLAYER)], authority);
    expect(get(state, 'w1').camp).toBe('foe');
  });

  it('goes by the sides without factions', () => {
    const state = deriveState([ev({ t: 'start', title: 'x' }), ev({ t: 'join', combatants: [...combatants, { pid: 'n', name: 'N', side: 'neutral', kind: 'npc' }] })], authority);
    expect(state.combatants.map((item) => item.camp).sort()).toEqual(['foe', 'foe', 'friend', 'neutral']);
    expect(opposes(state, get(state, 'bram'), get(state, 'n'))).toBe(true);
    expect(relationBetween(state, get(state, 'bram'), get(state, 'w1'))).toBe('hostile');
  });

  it('offers whoever players cannot place yet beside the opponents', () => {
    const state = deriveState(opening(), authority);
    const bram = get(state, 'bram');
    const unknown = { ...get(state, 'w1'), pid: 'x', faction: null, hidden: true, side: 'neutral' as const, camp: 'neutral' as const };
    expect(opposes(state, bram, unknown)).toBe(false);
    expect(mayBeFoe(state, bram, unknown)).toBe(true);
    expect(mayBeFoe(state, unknown, unknown)).toBe(false);
  });
});

describe('factions from the campaign', () => {
  interface Person {
    source: string;
    ref: string;
    side: EncounterSide;
    faction?: string;
  }
  const join = (member: FactionSource['members'][number], side: EncounterSide): Person => ({ ...member, side });
  const party: FactionSource = { ref: `party:${BRAM}`, name: ' The Lanterns ', image, side: 'players', symbol: 'shield', members: [{ source: 'pc', ref: 'bram' }, { source: 'pc', ref: 'tamsin' }] };
  const guild: FactionSource = { ref: `world:${BRAM}`, name: 'Ferry guild', side: 'enemies', symbol: 'coins', hidden: true, members: [] };
  const present: Person[] = [
    { source: 'pc', ref: 'bram', side: 'players', faction: 'players' },
    { source: 'monster', ref: 'wolf', side: 'enemies', faction: 'enemies' },
  ];

  it('make a party of characters our side while that one is plain', () => {
    const factions = sideFactions(present);
    expect(becomesOurs(factions, party)).toBe(true);
    const result = adopt(factions, present, party, () => 'new', join);
    expect(result.id).toBe('players');
    expect(result.factions).toHaveLength(2);
    expect(result.factions[0]).toMatchObject({ id: 'players', name: 'The Lanterns', side: 'players', image, ref: party.ref });
    expect(result.participants.map((item) => [item.ref, item.side])).toEqual([['bram', 'players'], ['wolf', 'enemies'], ['tamsin', 'players']]);
  });

  it('make a second party an ally that takes its members along', () => {
    const first = adopt(sideFactions(present), present, party, () => 'new', join);
    const second = { ...party, ref: `party:${PLAYER}`, name: 'Night watch', members: [{ source: 'pc' as const, ref: 'tamsin' }] };
    expect(becomesOurs(first.factions, second)).toBe(false);
    const result = adopt(first.factions, first.participants, second, () => 'watch', join);
    expect(result.factions[2]).toMatchObject({ id: 'watch', name: 'Night watch', side: 'allies' });
    expect(result.participants.find((item) => item.ref === 'tamsin')).toMatchObject({ side: 'allies', faction: 'watch' });
    expect(result.participants).toHaveLength(3);
  });

  it('keep an organization hidden that players do not know', () => {
    const result = adopt(sideFactions(present), present, { ...guild, name: 'x'.repeat(80) }, () => 'guild', join);
    expect(result.factions[2]).toMatchObject({ id: 'guild', side: 'enemies', hidden: true, tone: freeTone(sideFactions(present)) });
    expect(result.factions[2]?.name).toHaveLength(60);
    expect(parsePreparedFactions(result.factions)).toHaveLength(3);
  });
});

describe('what goes with an encounter', () => {
  it('are its slides and the pictures uploaded for its factions', () => {
    const slide = { ...image, path: `${BRAM}/01a24f67-bae7-77a8-bb61-c224b3b185b9.bin` };
    const uploaded: PreparedFaction = { ...hand, image, own: true };
    const borrowed: PreparedFaction = { ...wardens, image: { ...image, path: `${BRAM}/01a24f67-bae7-77a8-bb61-c224b3b185c0.bin` } };
    expect(ownImages({ slides: [{ image: slide }], factions: [ours, uploaded, borrowed] }).sort()).toEqual([slide.path, image.path].sort());
  });
});

describe('news about factions', () => {
  it('name the last word on each pair since the turn began', () => {
    const relation = (at: number, a: string, b: string, value: 'neutral' | 'allied') => ({ seq: at, secret: false, kind: 'relation' as const, a, b, relation: value });
    const marks = [relation(1, 'ours', 'wardens', 'allied'), relation(6, 'ours', 'wardens', 'neutral'), relation(7, 'wardens', 'ours', 'allied'), { seq: 8, secret: false, kind: 'reveal' as const, faction: 'hand' }];
    expect(factionNews({ factionMarks: marks, turnSeq: 5 }).map((mark) => mark.seq)).toEqual([8, 7]);
    expect(factionNews({ factionMarks: marks, turnSeq: 8 })).toEqual([]);
  });
});

describe('the lobby with factions', () => {
  it('groups by faction, and puts strangers last for players', () => {
    const events = opening();
    const keys = (list: EncounterEvent[]) => lobbySections(deriveState(list, authority)).map((item) => [item.key, item.entries.length]);
    expect(keys(events)).toEqual([['faction:ours', 1], ['faction:wardens', 1], ['faction:hand', 1]]);
    expect(keys(forPlayers(events))).toEqual([['faction:ours', 1], ['faction:wardens', 1], ['unknown', 1]]);
  });
});
