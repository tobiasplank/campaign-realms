import { describe, expect, it } from 'vitest';
import { concealOpponents } from '../../../encounters/conceal';
import type { DmEvent, JoinedCombatant, PublicEvent, StatsEntry } from '../../../encounters/events';
import { deriveState } from '../../../encounters/state';
import type { HandoffStorage } from '../../../ui/handoff';
import { changed, undoing } from '../changes';
import type { Figure, FigureOf } from '../figure';
import { foesOn, handFight, insteadOfNpcs, lineupOn, nextToPlace, takeFight } from '../lineup';

const FIGHT = '01a24f67-bae7-77a8-bb61-c224b3b185a1';
const MAP = '01a24f67-bae7-77a8-bb61-c224b3b185a2';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const GRAF = '01a24f67-bae7-77a8-bb61-c224b3b185b7';

let count = 0;
const mark = () => `mark-${++count}`;
const figure = (of: FigureOf, more: Partial<Figure> = {}): Figure => ({ id: mark(), of, x: 10, y: 20, size: 'medium', spot: mark(), ...more });

const people: JoinedCombatant[] = [
  { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
  { pid: 'wolf', name: 'Wolf', side: 'players', kind: 'monster' },
  { pid: 'g1', name: 'Goblin 1', side: 'enemies', kind: 'monster' },
  { pid: 'g2', name: 'Goblin 2', side: 'enemies', kind: 'monster' },
];
const stats: StatsEntry = { pid: 'graf', ac: 17, hpMax: 77, initMod: 1, npcId: GRAF };
/** As a DM role reads it, with one opponent players don't know */
function state(...more: (PublicEvent | DmEvent)[]) {
  const hidden = concealOpponents([{ pid: 'graf', name: 'Graf', side: 'enemies', kind: 'npc' }], [stats]);
  const events: (PublicEvent | DmEvent)[] = [{ t: 'start', title: 'Zollfeste' }, { t: 'join', combatants: [...people, ...hidden.combatants] }, { t: 'stats', entries: hidden.stats }, ...more];
  return deriveState(events.map((event, index) => ({ seq: index + 1, authorId: 'dm', scope: event.t === 'stats' ? ('gm' as const) : ('all' as const), createdAt: '2026-12-27T10:00:00Z', event })), { dmIds: new Set(['dm']), owners: new Map() });
}
const pids = (list: readonly { pid: string }[]) => list.map(({ pid }) => pid);

describe('putting a fight on a map', () => {
  it('asks for opponents first and then for the side of the party', () => {
    const lineup = lineupOn(FIGHT, state(), []);
    expect([pids(lineup.foes), pids(lineup.party), lineup.here, lineup.asNpc]).toEqual([['g1', 'g2', 'graf'], ['bram', 'wolf'], [], []]);
    const first = nextToPlace({ encounter: FIGHT, hidden: false }, lineup, ({ pid }) => (pid === 'g2' ? 'large' : 'medium'));
    expect(first).toEqual({
      side: 'foes',
      who: [
        { of: { kind: 'fighter', encounter: FIGHT, pid: 'g1' }, size: 'medium', hidden: false },
        { of: { kind: 'fighter', encounter: FIGHT, pid: 'g2' }, size: 'large', hidden: false },
        // Players don't know this one yet, so it is kept back without being asked for
        { of: { kind: 'fighter', encounter: FIGHT, pid: 'graf' }, size: 'medium', hidden: true },
      ],
    });
  });

  it('keeps opponents back on request, never the party', () => {
    const fight = { encounter: FIGHT, hidden: true };
    expect(nextToPlace(fight, lineupOn(FIGHT, state(), []), () => 'medium')?.who.every(({ hidden }) => hidden)).toBe(true);
    const foes = ['g1', 'g2', 'graf'].map((pid) => figure({ kind: 'fighter', encounter: FIGHT, pid }));
    expect(nextToPlace(fight, lineupOn(FIGHT, state(), foes), () => 'medium')).toEqual({
      side: 'party',
      who: [
        { of: { kind: 'character', id: BRAM }, size: 'medium', hidden: false },
        { of: { kind: 'fighter', encounter: FIGHT, pid: 'wolf' }, size: 'medium', hidden: false },
      ],
    });
  });

  it('leaves alone who stands there, and takes figures of another fight for others', () => {
    const standing = [figure({ kind: 'character', id: BRAM }), figure({ kind: 'fighter', encounter: FIGHT, pid: 'g1' }), figure({ kind: 'fighter', encounter: MAP, pid: 'g2' })];
    const lineup = lineupOn(FIGHT, state(), standing);
    expect([pids(lineup.here), pids(lineup.foes), pids(lineup.party)]).toEqual([['bram', 'g1'], ['g2', 'graf'], ['wolf']]);
  });

  it('needs no spot for the defeated', () => {
    expect(pids(lineupOn(FIGHT, state({ t: 'health', pid: 'g1', state: 'defeated' }), []).foes)).toEqual(['g2', 'graf']);
  });

  it('turns the figure of an NPC into the fighter where it stands, once for each, and back', () => {
    const before = [figure({ kind: 'npc', id: GRAF }, { x: 300, y: 400, size: 'large' }), figure({ kind: 'npc', id: GRAF })];
    const lineup = lineupOn(FIGHT, state(), before);
    expect(pids(lineup.foes)).toEqual(['g1', 'g2']);
    const { drop, figures } = insteadOfNpcs(FIGHT, lineup, mark);
    // Hidden in the fight: players must not see the known figure change into an unknown one
    expect(figures).toMatchObject([{ of: { kind: 'fighter', encounter: FIGHT, pid: 'graf' }, x: 300, y: 400, size: 'large', kept: true }]);
    const steps = [{ do: 'drop', ids: drop }, { do: 'place', figures }] as const;
    const after = steps.reduce(changed, before);
    expect(after.map(({ of }) => of.kind)).toEqual(['npc', 'fighter']);
    expect(lineupOn(FIGHT, state(), after).asNpc).toEqual([]);
    const back = steps.flatMap((step) => undoing(before, step, mark)).reduce(changed, after);
    expect(back.map(({ of, x }) => [of.kind, x]).sort()).toEqual([['npc', 10], ['npc', 300]]);
  });

  it('finds the opponents to take off, also those nobody knows any more', () => {
    const of = (encounter: string, pid: string) => figure({ kind: 'fighter', encounter, pid });
    const [g1, wolf, gone, other] = [of(FIGHT, 'g1'), of(FIGHT, 'wolf'), of(FIGHT, 'gone'), of(MAP, 'g1')];
    expect(foesOn(FIGHT, state(), [figure({ kind: 'character', id: BRAM }), g1, wolf, gone, other])).toEqual([g1.id, gone.id]);
  });

  it('hands the fight to one map once, and nothing else', () => {
    const kept = new Map<string, string>();
    const store: HandoffStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value), removeItem: (key) => void kept.delete(key) };
    handFight(MAP, { encounter: FIGHT, hidden: true }, 1000, store);
    expect(takeFight(FIGHT, 1000, store)).toBeNull();
    expect(takeFight(MAP, 1000, store)).toEqual({ encounter: FIGHT, hidden: true });
    expect(takeFight(MAP, 1000, store)).toBeNull();
    for (const value of ['{', '[]', '{"encounter":"x","hidden":true}', `{"encounter":"${FIGHT}","hidden":1}`, `{"encounter":"${FIGHT}","hidden":true,"more":1}`]) {
      kept.set(`realm-handoff:fight-on-map:${MAP}`, JSON.stringify({ v: 1, value, at: 1000 }));
      expect(takeFight(MAP, 1000, store)).toBeNull();
    }
  });
});
