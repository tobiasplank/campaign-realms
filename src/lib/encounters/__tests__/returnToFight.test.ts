import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { describeEncounter } from '../describe';
import { eventProblem, type EncounterEvent, type PublicEvent } from '../events';
import { DEFAULT_PURSUIT_RULES as rules, roundRules } from '../pursuitRules';
import { chaseEnds, type EndChoice } from '../pursuitState';
import { parsePublicEvent } from '../eventParse';
import { comeBack, fightersAfter, returnToFight, roundsLater, unopposed } from '../returnToFight';
import { decidedResult, deriveState, nextTurn } from '../state';

const DM = 'dm-user';
const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
const state = (...events: PublicEvent[]) =>
  deriveState(
    events.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: DM, scope: 'all', createdAt: '2026-12-24T10:00:00Z', event })),
    authority,
  );
const pids = ['mira', 'tam', 'guard'];
const runner = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 3 });
/** Mira (18), Tam (17) and the guard (16); Mira's turn */
const chase: PublicEvent[] = [
  {
    t: 'join',
    combatants: [
      { pid: 'mira', name: 'Mira', side: 'players', kind: 'npc' },
      { pid: 'tam', name: 'Tam', side: 'players', kind: 'npc' },
      { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' },
    ],
  },
  { t: 'inits', rolls: pids.map((pid, index) => ({ pid, value: 18 - index, dice: [18 - index], mod: 0 })) },
  { t: 'pursuit', id: 'h1', quarry: ['mira', 'tam'], pursuers: ['guard'], runners: [runner('mira', 90), runner('tam', 90), runner('guard', 0)], rules: roundRules(rules) },
  { t: 'turn', pid: 'mira', round: 1 },
];
const picks = (...entries: [string, EndChoice][]) => new Map(entries);
const values: Record<string, number> = { mira: 3, tam: 9, guard: 20 };
const roll = ({ pid }: { pid: string }) => ({ value: values[pid], dice: [values[pid]], mod: 0 });
const away = (all: ReturnType<typeof state>) => all.combatants.filter((item) => item.away).map((item) => item.pid);

describe('back from a pursuit into the fight', () => {
  it('takes only who was sent back, and the pursuers', () => {
    const before = state(...chase);
    expect(fightersAfter(before, picks(['tam', 'open'])).map((item) => item.pid)).toEqual(['tam', 'guard']);
    const after = state(...chase, returnToFight(before, picks(['tam', 'open']), null));
    expect(after.track).toBeNull();
    expect(away(after)).toEqual(['mira']);
    // Mira had no choice, so nothing is said about her; her turn passes on
    expect(chaseEnds(after).get('mira')?.fate).toBeNull();
    expect([after.turn, after.round]).toEqual(['tam', 1]);
  });

  it('keeps the turn of whoever fights on, and its initiative', () => {
    const after = state(...chase, returnToFight(state(...chase), picks(['mira', 'open'], ['tam', 'caught']), null));
    expect([after.turn, after.round, after.turnSeq]).toEqual(['mira', 1, 4]);
    expect(away(after)).toEqual(['tam']);
    expect(after.combatants.map((item) => item.initiative)).toEqual([18, 17, 16]);
    expect(nextTurn(after)).toEqual({ pid: 'guard', round: 1 });
  });

  it('keeps an end another window entered in the meantime', () => {
    const lagging = returnToFight(state(...chase), picks(['tam', 'open']), null);
    const after = state(...chase, { t: 'place', places: [{ pid: 'mira', fate: 'stopped' }] }, lagging);
    expect(chaseEnds(after).get('mira')?.fate).toBe('stopped');
  });

  it('rolls anew for everyone in the fight, also after an order set by hand, and begins a new round', () => {
    const events: PublicEvent[] = [...chase, { t: 'order', pids: ['mira', 'tam', 'guard'] }];
    const after = state(...events, returnToFight(state(...events), picks(['mira', 'open'], ['tam', 'open']), roll));
    expect(after.combatants.map((item) => item.pid)).toEqual(['guard', 'tam', 'mira']);
    expect([after.turn, after.round]).toEqual(['guard', 2]);
  });

  it('leaves the initiative of whoever stays out alone', () => {
    const after = state(...chase, returnToFight(state(...chase), picks(['tam', 'open']), roll));
    expect(after.combatants.find((item) => item.pid === 'mira')?.initiative).toBe(18);
    expect(after.turn).toBe('guard');
  });

  it('begins the next round when the last one was closing', () => {
    const events: PublicEvent[] = [...chase, { t: 'turn', pid: 'guard', round: 2 }, { t: 'roundend', round: 2 }];
    const before = state(...events);
    expect(before.track?.closing).toBeTruthy();
    const after = state(...events, returnToFight(before, picks(['tam', 'open']), null));
    expect([after.turn, after.round]).toEqual(['tam', 3]);
  });

  it('names who fights on apart from the ends of the others', () => {
    const after = state(...chase, returnToFight(state(...chase), picks(['tam', 'open'], ['mira', 'caught']), null));
    expect(after.chaseMarks).toHaveLength(2);
    expect(after.chaseMarks.at(-1)).toMatchObject({ kind: 'end', runners: [{ pid: 'mira', fate: 'caught' }, { pid: 'guard', fate: null }], fights: ['tam'] });
    expect(chaseEnds(after).has('tam')).toBe(false);
  });

  it('leaves out a pursuer that turned back, without calling the fight won', () => {
    const events: PublicEvent[] = [...chase, { t: 'place', places: [{ pid: 'guard', fate: 'stopped' }] }];
    const before = state(...events);
    expect(unopposed(fightersAfter(state(...chase), picks(['tam', 'open'])))).toBe(false);
    expect(unopposed(fightersAfter(before, picks(['tam', 'open'])))).toBe(true);
    const back = returnToFight(before, picks(['tam', 'open']), null);
    const after = state(...events, back);
    expect(away(after)).toEqual(['mira', 'guard']);
    expect(chaseEnds(after).get('guard')?.fate).toBe('stopped');
    expect(decidedResult(after)).toBeNull();
    const guard = after.combatants.find((item) => item.pid === 'guard')!;
    const joined = state(...events, back, comeBack(guard, null));
    expect(away(joined)).toEqual(['mira']);
    expect(chaseEnds(joined).has('guard')).toBe(false);
  });

  it('counts only once: a second window changes nothing', () => {
    const first = returnToFight(state(...chase), picks(['tam', 'open'], ['mira', 'caught']), null);
    const second = returnToFight(state(...chase), picks(['mira', 'open'], ['tam', 'escaped']), roll);
    const before = state(...chase, first);
    const after = state(...chase, first, second);
    expect({ ...after, accepted: before.accepted }).toEqual(before);
    expect(after.chaseMarks.filter((mark) => mark.kind === 'end').map((mark) => mark.seq)).toEqual([chase.length + 1]);
  });

  it('fits into one event however many fight', () => {
    const many = Array.from({ length: 120 }, (_, index) => `abcdefg${String(index).padStart(3, '0')}`);
    const event: PublicEvent = { t: 'chaseoff', fates: many.map((pid) => ({ pid, fate: 'escaped' })), fight: true, rolls: many.map((pid) => [pid, 20, 10]) };
    expect(eventProblem(event, 'all')).toBeNull();
  });

  it('gives nobody a second turn in the round it ran with others', () => {
    // The guard (16) runs with its captain (17)
    const pack: PublicEvent[] = [
      { t: 'join', combatants: [{ pid: 'mira', name: 'Mira', side: 'players', kind: 'npc' }, { pid: 'captain', name: 'Captain', side: 'enemies', kind: 'monster' }, { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' }] },
      { t: 'inits', rolls: ['mira', 'captain', 'guard'].map((pid, index) => ({ pid, value: 18 - index, dice: [18 - index], mod: 0 })) },
      { t: 'pursuit', id: 'h1', quarry: ['mira'], pursuers: ['captain', 'guard'], runners: [runner('mira', 90), runner('captain', 0), runner('guard', 0)], rules: roundRules(rules) },
      { t: 'turn', pid: 'captain', round: 1 },
      { t: 'run', round: 1, runs: [{ pid: 'captain', feet: 30 }, { pid: 'guard', feet: 30 }] },
    ];
    const before = state(...pack);
    expect(before.track?.runners.find((item) => item.pid === 'guard')?.led).toBe(1);
    const after = state(...pack, returnToFight(before, picks(['mira', 'open']), null));
    expect(after.turn).toBe('captain');
    expect(nextTurn(after)).toEqual({ pid: 'mira', round: 2 });
    expect(nextTurn(state(...pack, returnToFight(before, picks(['mira', 'open']), null), { t: 'turn', pid: 'captain', round: 2 }))).toEqual({ pid: 'guard', round: 2 });
  });

  it('sees nobody on the other side when the only opponents left are defeated', () => {
    const fallen: PublicEvent[] = [
      ...chase,
      { t: 'join', combatants: [{ pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' }] },
      { t: 'health', pid: 'wolf', state: 'defeated' },
      { t: 'place', places: [{ pid: 'guard', fate: 'stopped' }] },
    ];
    const before = state(...fallen);
    expect(unopposed(fightersAfter(before, picks(['tam', 'open'])))).toBe(true);
    // The guard turned back and wasn't beaten
    expect(decidedResult(state(...fallen, returnToFight(before, picks(['tam', 'open']), null)))).toBeNull();
    expect(decidedResult(state(...fallen, returnToFight(before, picks(['tam', 'open']), null), { t: 'away', pid: 'guard', on: false }, { t: 'health', pid: 'guard', state: 'defeated' }))).toBe('victory');
  });

  it('changes nothing without a pursuit', () => {
    const before = state(...chase.slice(0, 2));
    expect({ ...state(...chase.slice(0, 2), { t: 'chaseoff', fight: true }), accepted: before.accepted }).toEqual(before);
  });
});

describe('joining the fight later', () => {
  const events = [...chase, returnToFight(state(...chase), picks(['tam', 'open'], ['mira', 'escaped']), null)];
  const mira = (all: ReturnType<typeof state>) => all.combatants.find((item) => item.pid === 'mira')!;

  it('comes back with the initiative it had, and its escape no longer counts', () => {
    const out = state(...events);
    expect(chaseEnds(out).get('mira')?.fate).toBe('escaped');
    const after = state(...events, comeBack(mira(out), null));
    expect(mira(after)).toMatchObject({ away: false, initiative: 18 });
    expect(chaseEnds(after).has('mira')).toBe(false);
    expect(after.turn).toBe('tam');
  });

  it('comes back with a new roll at its new place, also after an order set by hand', () => {
    const fixed: PublicEvent[] = [...events, { t: 'order', pids: ['mira', 'tam', 'guard'] }];
    const out = state(...fixed);
    const after = state(...fixed, comeBack(mira(out), roll));
    expect(after.combatants.map((item) => item.pid)).toEqual(['tam', 'guard', 'mira']);
    expect(mira(after)).toMatchObject({ away: false, initiative: 3 });
  });

  it('never acts twice in a round after a new roll', () => {
    // Mira acted, fled and is back with 3, behind Tam whose turn it is
    const out = state(...events);
    expect(out.turn).toBe('tam');
    const after = state(...events, comeBack(mira(out), roll));
    expect(nextTurn(after)).toEqual({ pid: 'guard', round: 1 });
    const guards: PublicEvent = { t: 'turn', pid: 'guard', round: 1 };
    expect(nextTurn(state(...events, comeBack(mira(out), roll), guards))).toEqual({ pid: 'tam', round: 2 });
    const later: PublicEvent[] = [guards, { t: 'turn', pid: 'tam', round: 2 }, { t: 'turn', pid: 'guard', round: 2 }];
    expect(nextTurn(state(...events, comeBack(mira(out), roll), ...later))).toEqual({ pid: 'mira', round: 2 });
  });

  it('keeps its first roll when two windows bring it back', () => {
    const out = state(...events);
    const after = state(...events, comeBack(mira(out), roll), comeBack(mira(out), () => ({ value: 19, dice: [19], mod: 0 })));
    expect(mira(after).initiative).toBe(3);
  });

  it('still sorts by an initiative entered by hand afterwards', () => {
    const out = state(...events);
    const by = (pid: string, value: number): PublicEvent => ({ t: 'init', pid, value, dice: [value], mod: 0 });
    expect(state(...events, comeBack(mira(out), roll), by('guard', 20)).combatants.map((item) => item.pid)).toEqual(['guard', 'tam', 'mira']);
    const fixed: PublicEvent[] = [...events, { t: 'order', pids: ['mira', 'tam', 'guard'] }];
    expect(state(...fixed, comeBack(mira(out), roll), by('mira', 20)).combatants[0].pid).toBe('mira');
  });
});

describe('the lines of the chat', () => {
  const lines = (...events: PublicEvent[]) => describeEncounter(events.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: DM, scope: 'all', createdAt: '2026-12-24T10:00:00Z', event })), authority, { ...en.cockpitChat.encounter, ...en.fightLines }, {}, {});

  it('tell the new initiative and the round that begins with the end of the pursuit', () => {
    const said = lines(...chase, returnToFight(state(...chase), picks(['tam', 'open']), roll)).slice(-3);
    expect(said.map((line) => line.symbol)).toEqual(['chase', 'initiative', 'turn']);
    expect(said[1].text).toContain('Guard 20');
    expect(said[1].text).toContain('Tam 9');
    expect(said[2]).toMatchObject({ kind: 'round', round: 2, actor: 'guard' });
  });

  it('tell the new roll of whoever comes back', () => {
    const events = [...chase, returnToFight(state(...chase), picks(['tam', 'open']), null)];
    const mira = state(...events).combatants.find((item) => item.pid === 'mira')!;
    expect(lines(...events, comeBack(mira, roll)).at(-1)).toMatchObject({ symbol: 'initiative', actor: 'mira', badge: { value: '3' } });
    expect(lines(...events, comeBack(mira, null))).toHaveLength(lines(...events).length);
  });
});

describe('those who are still behind when the fight goes on', () => {
  /** The guard is at 0 feet, a dog with Speed 40 at 0 and a scout at 60 */
  const hunt: PublicEvent[] = [
    { t: 'join', combatants: [{ pid: 'mira', name: 'Mira', side: 'players', kind: 'npc' }, { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' }, { pid: 'dog', name: 'Dog', side: 'enemies', kind: 'monster' }, { pid: 'scout', name: 'Scout', side: 'enemies', kind: 'monster' }] },
    { t: 'inits', rolls: ['guard', 'mira', 'dog', 'scout'].map((pid, index) => ({ pid, value: 18 - index, dice: [18 - index], mod: 0 })) },
    { t: 'pursuit', id: 'h1', quarry: ['mira'], pursuers: ['guard', 'dog', 'scout'], runners: [runner('mira', 90), runner('guard', 0), { ...runner('dog', 0), speed: 45 }, runner('scout', 60)], rules: roundRules(rules) },
    { t: 'turn', pid: 'guard', round: 1 },
  ];
  const open = picks(['mira', 'open']);

  it('get there after the first one, by their distance and Speed', () => {
    expect(roundsLater(state(...hunt), open)).toEqual(new Map([['guard', 2], ['dog', 1]]));
    expect(roundsLater(state(...hunt), picks())).toEqual(new Map());
    // Nobody is nearer: the fight begins when the first one is there
    expect(roundsLater(state(...chase), picks(['mira', 'open']))).toEqual(new Map());
  });

  it('come in their round, and the turn passes to someone who is there', () => {
    const event = returnToFight(state(...hunt), open, null, new Map([['guard', 2], ['dog', 1]]));
    expect(parsePublicEvent(event)).toEqual(event);
    const after = state(...hunt, event);
    expect([after.turn, after.round]).toEqual(['mira', 1]);
    expect(after.combatants.map((item) => [item.pid, item.arrives])).toEqual([['guard', 3], ['mira', null], ['dog', 2], ['scout', null]]);
    const second = state(...hunt, event, { t: 'turn', pid: 'mira', round: 2 });
    expect(away(second)).toEqual(['guard']);
  });

  it('count from the new round after new initiative', () => {
    const event = returnToFight(state(...hunt), open, () => ({ value: 10, dice: [10], mod: 0 }), new Map([['guard', 1]]));
    expect(event.arrives).toEqual([['guard', 3]]);
    const after = state(...hunt, event);
    expect([after.round, away(after)]).toEqual([2, ['guard']]);
  });

  it('never are everyone, and only those who fight on', () => {
    const all = state(...hunt, returnToFight(state(...hunt), open, null, new Map(['mira', 'guard', 'dog', 'scout'].map((pid) => [pid, 2]))));
    expect(away(all)).toEqual([]);
    expect(parsePublicEvent({ t: 'chaseoff', arrives: [['guard', 3]] })).toBeNull();
    for (const arrives of [[['guard', 0]], [['guard']], [['guard', 2], ['guard', 3]], 'guard']) expect(parsePublicEvent({ t: 'chaseoff', fight: true, arrives })).toBeNull();
  });
});
