import { describe, expect, it } from 'vitest';
import { concealOpponents } from '../../../encounters/conceal';
import type { DmEvent, JoinedCombatant, PublicEvent, StatsEntry } from '../../../encounters/events';
import { deriveState } from '../../../encounters/state';
import type { HandoffStorage } from '../../../ui/handoff';
import { changed, undoing } from '../changes';
import type { Figure, FigureOf } from '../figure';
import { clearedBy, clearing, handFight, insteadOfNpcs, isPlaced, lineupOn, nextToPlace, nowHidden, takeFight, toLink, uncleared } from '../lineup';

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
    const { drop, figures } = insteadOfNpcs(FIGHT, lineup.asNpc, mark);
    // Hidden in the fight: players must not see the known figure change into an unknown one
    expect(figures).toMatchObject([{ of: { kind: 'fighter', encounter: FIGHT, pid: 'graf' }, x: 300, y: 400, size: 'large', kept: true, npc: GRAF }]);
    const steps = [{ do: 'drop', ids: drop }, { do: 'place', figures }] as const;
    const after = steps.reduce(changed, before);
    expect(after.map(({ of }) => of.kind)).toEqual(['npc', 'fighter']);
    expect(lineupOn(FIGHT, state(), after).asNpc).toEqual([]);
    const back = steps.flatMap((step) => undoing(before, step, mark)).reduce(changed, after);
    expect(back.map(({ of, x }) => [of.kind, x]).sort()).toEqual([['npc', 10], ['npc', 300]]);
  });

  it('joins every NPC once, and waits for none a DM role turned back', () => {
    const npc = figure({ kind: 'npc', id: GRAF });
    const others = [...people.filter(({ kind }) => kind !== 'pc').map(({ pid }) => figure({ kind: 'fighter', encounter: FIGHT, pid })), figure({ kind: 'character', id: BRAM })];
    const linked = new Set<string>();
    // Comes onto the map only while the others are being placed
    expect(toLink(lineupOn(FIGHT, state(), []), linked)).toEqual([]);
    const lineup = lineupOn(FIGHT, state(), [...others, npc]);
    expect([toLink(lineup, linked).map(({ who }) => who.pid), isPlaced(lineup, linked)]).toEqual([['graf'], false]);
    linked.add('graf');
    expect([toLink(lineup, linked), isPlaced(lineup, linked)]).toEqual([[], true]);
    expect(isPlaced(lineupOn(FIGHT, state(), [npc]), linked)).toBe(false);
  });

  const fighter = (pid: string, more: Partial<Figure> = {}, encounter = FIGHT) => figure({ kind: 'fighter', encounter, pid }, more);
  const apply = (figures: readonly Figure[], changes: ReturnType<typeof clearedBy>) => changes.reduce(changed, figures);

  it('clears a map of the opponents, also those nobody knows any more', () => {
    const [bram, g1, wolf, gone, other] = [figure({ kind: 'character', id: BRAM }), fighter('g1'), fighter('wolf'), fighter('gone'), fighter('g1', {}, MAP)];
    const all = [bram, g1, wolf, gone, other];
    const cleared = clearing(FIGHT, state(), all, mark);
    expect(cleared).toEqual({ off: [g1, gone], back: [] });
    expect(apply(all, clearedBy(cleared))).toEqual([bram, wolf, other]);
  });

  it('makes an NPC who stood there before one again, where it stands now', () => {
    const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });
    const placed = fighter('graf', { x: 90 });
    const stood = fighter('graf', { x: 70, y: 80, size: 'large', npc: GRAF });
    expect(clearing(FIGHT, known, [placed], mark).off).toEqual([placed]);
    const after = apply([stood], clearedBy(clearing(FIGHT, known, [stood], mark)));
    expect(after).toEqual([{ id: expect.any(String), spot: expect.any(String), of: { kind: 'npc', id: GRAF }, size: 'large', x: 70, y: 80 }]);
    // On the side of the party as well
    expect(clearing(FIGHT, known, [fighter('wolf', { npc: GRAF })], mark).back).toHaveLength(1);
  });

  it('never shows whom players do not see or know', () => {
    // Stands there as "Unknown": as an NPC it would show its name
    const unknown = fighter('graf', { npc: GRAF });
    const cleared = clearing(FIGHT, state(), [unknown], mark);
    const after = apply([unknown], clearedBy(cleared));
    expect(after[0].kept).toBe(true);
    // Which a DM role is told, but not of one it hid itself
    expect(nowHidden(cleared)).toEqual([unknown]);
    expect(nowHidden(clearing(FIGHT, state(), [fighter('graf', { kept: true, npc: GRAF })], mark))).toEqual([]);
    expect(apply(after, uncleared(cleared, after, mark))).toMatchObject([{ of: unknown.of, npc: GRAF }]);
    expect(clearing(FIGHT, state(), [fighter('gone', { npc: GRAF })], mark).back[0].npc.kept).toBe(true);
    // Hidden by a DM role: comes back hidden, taken off and as an NPC
    const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });
    const hidden = [fighter('g1', { kept: true }), fighter('graf', { kept: true, npc: GRAF })];
    const gone = clearing(FIGHT, known, hidden, mark);
    const cleaned = apply(hidden, clearedBy(gone));
    expect(cleaned.map(({ of, kept }) => [of.kind, kept])).toEqual([['npc', true]]);
    expect(apply(cleaned, uncleared(gone, cleaned, mark)).map(({ kept }) => kept)).toEqual([true, true]);
    // Hidden only after clearing: that stays as well
    const shown = [fighter('graf', { npc: GRAF })];
    const open = clearing(FIGHT, known, shown, mark);
    const later = apply(shown, clearedBy(open)).map((one) => ({ ...one, kept: true as const }));
    expect(apply(later, uncleared(open, later, mark))[0].kept).toBe(true);
  });

  it('takes clearing back without undoing what others did since', () => {
    const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });
    const all = [fighter('g1', { x: 1 }), fighter('g2', { x: 2 }), fighter('graf', { x: 3, npc: GRAF })];
    const cleared = clearing(FIGHT, known, all, mark);
    const after = apply(all, clearedBy(cleared));
    const back = apply(after, uncleared(cleared, after, mark));
    expect(back.map(({ of, x, npc }) => [of.kind === 'fighter' && of.pid, x, npc])).toEqual([['g1', 1, undefined], ['g2', 2, undefined], ['graf', 3, GRAF]]);
    // Players must not recognise them by their old marks
    expect(back.some(({ id, spot }) => all.some((one) => one.id === id || one.spot === spot))).toBe(false);
    // Moved by somebody else, placed again, removed
    const moved = [...after.map((one) => ({ ...one, x: 40 })), fighter('g2', { x: 50 })];
    expect(apply(moved, uncleared(cleared, moved, mark)).map(({ of, x }) => [of.kind === 'fighter' && of.pid, x])).toEqual([['g2', 50], ['g1', 1], ['graf', 40]]);
    expect(apply([], uncleared(cleared, [], mark)).map(({ of }) => of.kind === 'fighter' && of.pid)).toEqual(['g1', 'g2']);
  });

  it('knows an NPC again that still stands there from a fight before', () => {
    const left = fighter('odo', { x: 5, npc: GRAF }, MAP);
    const { asNpc } = lineupOn(FIGHT, state(), [left]);
    expect(asNpc.map(({ who }) => who.pid)).toEqual(['graf']);
    expect(insteadOfNpcs(FIGHT, asNpc, mark)).toMatchObject({ drop: [left.id], figures: [{ of: { kind: 'fighter', encounter: FIGHT, pid: 'graf' }, x: 5, npc: GRAF }] });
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
