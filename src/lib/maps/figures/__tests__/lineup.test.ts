import { describe, expect, it } from 'vitest';
import { concealOpponents } from '../../../encounters/conceal';
import type { DmEvent, JoinedCombatant, PublicEvent, StatsEntry } from '../../../encounters/events';
import { deriveState } from '../../../encounters/state';
import type { HandoffStorage } from '../../../ui/handoff';
import { changed, undoing } from '../changes';
import type { Figure, FigureOf } from '../figure';
import { clearedBy, clearing, handFight, insteadOfNpcs, isPlaced, lineupOn, nextToPlace, nowHidden, npcsIn, takeFight, toLink, uncleared } from '../lineup';
import { seenFigures, type KnownNpcs } from '../seen';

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
  const byName: KnownNpcs = new Map([[GRAF, 'Graf']]);
  const apply = (figures: readonly Figure[], changes: ReturnType<typeof clearedBy>) => changes.reduce(changed, figures);

  it('clears a map of the opponents, also those nobody knows any more', () => {
    const [bram, g1, wolf, gone, other] = [figure({ kind: 'character', id: BRAM }), fighter('g1'), fighter('wolf'), fighter('gone'), fighter('g1', {}, MAP)];
    const all = [bram, g1, wolf, gone, other];
    const cleared = clearing(FIGHT, state(), all, mark, byName);
    expect(cleared).toEqual({ off: [g1, gone], back: [] });
    expect(apply(all, clearedBy(cleared))).toEqual([bram, wolf, other]);
  });

  it('makes an NPC who stood there before one again, where it stands now', () => {
    const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });
    const placed = fighter('graf', { x: 90 });
    const stood = fighter('graf', { x: 70, y: 80, size: 'large', npc: GRAF });
    expect(clearing(FIGHT, known, [placed], mark, byName).off).toEqual([placed]);
    const after = apply([stood], clearedBy(clearing(FIGHT, known, [stood], mark, byName)));
    expect(after).toEqual([{ id: expect.any(String), spot: expect.any(String), of: { kind: 'npc', id: GRAF }, size: 'large', x: 70, y: 80 }]);
    // On the side of the party as well
    expect(clearing(FIGHT, known, [fighter('wolf', { npc: GRAF })], mark, byName).back).toHaveLength(1);
  });

  it('never shows whom players do not see or know', () => {
    // Stands there as "Unknown": as an NPC it would show its name
    const unknown = fighter('graf', { npc: GRAF });
    const cleared = clearing(FIGHT, state(), [unknown], mark, byName);
    const after = apply([unknown], clearedBy(cleared));
    expect(after[0].kept).toBe(true);
    // Which a DM role is told, but not of one it hid itself
    expect(nowHidden(cleared)).toEqual([unknown]);
    expect(nowHidden(clearing(FIGHT, state(), [fighter('graf', { kept: true, npc: GRAF })], mark, byName))).toEqual([]);
    expect(apply(after, uncleared(cleared, after, mark))).toMatchObject([{ of: unknown.of, npc: GRAF }]);
    expect(clearing(FIGHT, state(), [fighter('gone', { npc: GRAF })], mark, byName).back[0].npc.kept).toBe(true);
    // Hidden by a DM role: comes back hidden, taken off and as an NPC
    const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });
    const hidden = [fighter('g1', { kept: true }), fighter('graf', { kept: true, npc: GRAF })];
    const gone = clearing(FIGHT, known, hidden, mark, byName);
    const cleaned = apply(hidden, clearedBy(gone));
    expect(cleaned.map(({ of, kept }) => [of.kind, kept])).toEqual([['npc', true]]);
    expect(apply(cleaned, uncleared(gone, cleaned, mark)).map(({ kept }) => kept)).toEqual([true, true]);
    // Hidden only after clearing: that stays as well
    const shown = [fighter('graf', { npc: GRAF })];
    const open = clearing(FIGHT, known, shown, mark, byName);
    const later = apply(shown, clearedBy(open)).map((one) => ({ ...one, kept: true as const }));
    expect(apply(later, uncleared(open, later, mark))[0].kept).toBe(true);
  });

  it('keeps an NPC back after the fight that players know by another name than its fighter, or not at all', () => {
    const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });
    // A DM role showed the fighter, but not that it is the stranger from before
    const shown = fighter('graf', { x: 5, npc: GRAF });
    const after = (npcs?: KnownNpcs) => {
      const cleared = clearing(FIGHT, known, [shown], mark, npcs);
      const figures = apply([shown], clearedBy(cleared));
      return { kept: figures[0].kept, seen: seenFigures(figures, null, new Set(), npcs ?? new Map(), ({ id }) => id)?.length, told: nowHidden(cleared), back: apply(figures, uncleared(cleared, figures, mark)) };
    };
    for (const npcs of [new Map([[GRAF, 'Fremder']]), new Map([[GRAF, null]]), undefined]) expect(after(npcs)).toMatchObject({ kept: true, seen: 0, told: [shown] });
    expect(after(byName)).toMatchObject({ kept: undefined, seen: 1, told: [] });
    // Undoing shows the fighter again
    expect(after().back).toMatchObject([{ of: shown.of, x: 5, npc: GRAF }]);
    expect(after().back[0].kept).toBeUndefined();
  });

  it('takes clearing back without undoing what others did since', () => {
    const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });
    const all = [fighter('g1', { x: 1 }), fighter('g2', { x: 2 }), fighter('graf', { x: 3, npc: GRAF })];
    const cleared = clearing(FIGHT, known, all, mark, byName);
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
    const { asNpc } = lineupOn(FIGHT, state(), [left], new Map([[MAP, []]]));
    expect(asNpc.map(({ who }) => who.pid)).toEqual(['graf']);
    expect(insteadOfNpcs(FIGHT, asNpc, mark)).toMatchObject({ drop: [left.id], figures: [{ of: { kind: 'fighter', encounter: FIGHT, pid: 'graf' }, x: 5, npc: GRAF }] });
  });

  /** Came onto the map with the fight before and stayed there, so its figure doesn't say which NPC it is */
  const over = (hidden = false, name = 'Graf') => new Map([[MAP, [{ pid: 'odo', npcId: GRAF, hidden, name }]]]);
  const known = state({ t: 'unveil', pid: 'graf', name: 'Graf' });

  it('takes over an NPC that only came with the fight before, and leaves that fight alone', () => {
    const left = fighter('odo', { x: 5, y: 6, size: 'large' }, MAP);
    const goblin = fighter('g1', {}, MAP);
    const before = [left, goblin];
    const lineup = lineupOn(FIGHT, known, before, over());
    expect([pids(lineup.foes), lineup.asNpc.map(({ who, figure: { id } }) => [who.pid, id])]).toEqual([['g1', 'g2'], [['graf', left.id]]]);
    const { drop, figures } = insteadOfNpcs(FIGHT, lineup.asNpc, mark);
    expect(figures).toEqual([{ id: expect.any(String), spot: expect.any(String), of: { kind: 'fighter', encounter: FIGHT, pid: 'graf' }, x: 5, y: 6, size: 'large' }]);
    const steps = [{ do: 'drop', ids: drop }, { do: 'place', figures }] as const;
    const after = steps.reduce(changed, before);
    expect(after).toHaveLength(2);
    // Clearing up after the fight before finds only its own, clearing up after this one takes it off
    expect(clearing(MAP, state(), after, mark)).toEqual({ off: [goblin], back: [] });
    expect(clearing(FIGHT, known, after, mark).off.map(({ of }) => of)).toEqual([figures[0].of]);
    const back = steps.flatMap((step) => undoing(before, step, mark)).reduce(changed, after);
    expect(back.map(({ of }) => of)).toEqual([goblin.of, left.of]);
  });

  it('keeps back whom players saw without knowing who it was', () => {
    const placed = (figures: Figure[], fights: Parameters<typeof lineupOn>[3]) => insteadOfNpcs(FIGHT, lineupOn(FIGHT, known, figures, fights).asNpc, mark).figures.map(({ kept }) => kept);
    expect(placed([fighter('odo', {}, MAP)], over())).toEqual([undefined]);
    expect(placed([fighter('odo', {}, MAP)], over(true))).toEqual([true]);
    expect(placed([fighter('odo', { kept: true }, MAP)], over())).toEqual([true]);
    // Went by another name in the fight before
    expect(placed([fighter('odo', {}, MAP)], over(false, 'Fremder'))).toEqual([true]);
    // Of a deleted fight nobody can say it any more
    expect(placed([fighter('odo', { npc: GRAF }, MAP)], new Map([[MAP, []]]))).toEqual([true]);
  });

  describe('an NPC a DM role put on the map itself', () => {
    const own = (more: Partial<Figure> = {}) => figure({ kind: 'npc', id: GRAF }, { x: 7, y: 8, ...more });
    const join = (npc: Figure, npcs?: KnownNpcs, fight = known) => {
      const { drop, figures, hidden } = insteadOfNpcs(FIGHT, lineupOn(FIGHT, fight, [npc], new Map(), npcs).asNpc, mark);
      return { after: ([{ do: 'drop', ids: drop }, { do: 'place', figures }] as const).reduce(changed, [npc]), told: hidden.map(({ name }) => name) };
    };
    const copy = (figures: readonly Figure[], npcs: KnownNpcs) => seenFigures(figures, null, new Set(), npcs, ({ id }) => id);

    it('never gets its name in the copy of players who saw somebody unknown there', () => {
      const secret: KnownNpcs = new Map([[GRAF, null]]);
      const npc = own();
      expect(copy([npc], secret)).toMatchObject([{ of: { kind: 'unknown' }, x: 7, y: 8 }]);
      const { after, told } = join(npc, secret);
      // Nobody stands on that spot any more, by whatever name
      expect(copy(after, secret)).toEqual([]);
      expect(after).toMatchObject([{ of: { kind: 'fighter', pid: 'graf' }, x: 7, y: 8, kept: true, npc: GRAF }]);
      expect(told).toEqual(['Graf']);
    });

    it('stays in sight under the name players know', () => {
      const { after, told } = join(own(), new Map([[GRAF, 'Graf']]));
      expect([copy(after, new Map())?.length, after[0].kept, told]).toEqual([1, undefined, []]);
      // Several of a kind are counted in the fight
      const counted = state({ t: 'unveil', pid: 'graf', name: 'Graf 2' });
      expect(join(own(), new Map([[GRAF, 'Graf']]), counted).after[0].kept).toBeUndefined();
    });

    it('is kept back when players know it by another name, or nobody can say', () => {
      expect(join(own(), new Map([[GRAF, 'Fremder']])).after[0].kept).toBe(true);
      expect(join(own(), new Map())).toMatchObject({ after: [{ kept: true }], told: ['Graf'] });
      expect(join(own())).toMatchObject({ after: [{ kept: true }] });
    });

    it('names only whom players saw until then', () => {
      expect(join(own({ kept: true }), new Map([[GRAF, null]]))).toMatchObject({ after: [{ kept: true }], told: [] });
      // Known by name, but hidden in the fight
      expect(join(own(), new Map([[GRAF, 'Graf']]), state()).told).toHaveLength(1);
    });

    it('asks only for those of the fight that stand there as NPCs', () => {
      const others = [figure({ kind: 'npc', id: BRAM }), fighter('graf', { npc: GRAF })];
      expect([npcsIn(known.combatants, others), npcsIn(known.combatants, [...others, own(), own()])]).toEqual([[], [GRAF]]);
    });
  });

  it('leaves figures of a fight that is not over', () => {
    const lineup = lineupOn(FIGHT, known, [fighter('odo', { npc: GRAF }, MAP)]);
    expect([lineup.asNpc, pids(lineup.foes)]).toEqual([[], ['g1', 'g2', 'graf']]);
  });

  it('prefers the NPC a DM role put there, then what was left last', () => {
    const [first, last, own] = [fighter('odo', { x: 1 }, MAP), fighter('odo', { x: 2, npc: GRAF }, MAP), figure({ kind: 'npc', id: GRAF }, { x: 3 })];
    const taken = (figures: Figure[]) => lineupOn(FIGHT, known, figures, over()).asNpc.map(({ figure: { x } }) => x);
    expect([taken([first, last, own]), taken([first, last])]).toEqual([[3], [2]]);
  });

  it('gives a figure to one of the fight only', () => {
    const twins = { ...known, combatants: [...known.combatants, { ...known.combatants.filter(({ pid }) => pid === 'graf')[0], pid: 'graf-2' }] };
    // The first one stands there already with the figure of the NPC
    const standing = lineupOn(FIGHT, twins, [fighter('graf', { npc: GRAF })], new Map([[FIGHT, []]]));
    expect([pids(standing.here), standing.asNpc, pids(standing.foes)]).toEqual([['graf'], [], ['g1', 'g2', 'graf-2']]);
    // Nobody stands there yet: one takes it, the other needs a place
    const fresh = lineupOn(FIGHT, twins, [fighter('odo', {}, MAP)], over());
    expect([fresh.asNpc.map(({ who }) => who.pid), pids(fresh.foes)]).toEqual([['graf'], ['g1', 'g2', 'graf-2']]);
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
