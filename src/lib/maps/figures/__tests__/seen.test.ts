import { describe, expect, it } from 'vitest';
import { coveredMask, withShape } from '../../fog/mask';
import type { Figure } from '../figure';
import { groupSees, onWholeMap, retagged, sameSeen, seenFigures, shownFigures, type GroupCopy, type GroupFog, type PlayerMove } from '../seen';

const figure = (id: string, x: number, more: Partial<Figure> = {}): Figure => ({ id, tag: `t-${id}`, of: { kind: 'marker', name: id }, size: 'medium', spot: `s-${id}`, x, y: 200, ...more });
/** The left half is uncovered */
const fog: GroupFog = { mask: withShape(coveredMask({ width: 800, height: 400 }), { kind: 'box', from: { x: 0, y: 0 }, to: { x: 400, y: 400 } }, true), shift: { x: 3, y: 1 } };
const NOBODY = new Set<string>();
const MIRA = new Set(['mira']);
const mira = (x: number) => figure('mira', x, { of: { kind: 'character', id: 'mira' } });
const npcs = new Map<string, string | null>([['known', 'Old Tom'], ['hidden', null]]);

describe('what a group sees of the figures', () => {
  it('is the same whatever stands in the fog or is kept back', () => {
    const seen = [figure('a', 100), mira(150)];
    const plain = seenFigures(seen, fog, NOBODY, npcs);
    const hidden = [
      figure('0', 600),
      figure('zz', 620, { of: { kind: 'fighter', encounter: 'e', pid: 'p' } }),
      figure('kept', 120, { kept: true }),
      figure('plan', 130, { of: { kind: 'planned', encounter: 'e', entry: '1', name: 'Goblin 3' } }),
      figure('gone', 640, { of: { kind: 'npc', id: 'unreadable' } }),
    ];
    expect(plain).toHaveLength(2);
    expect(seenFigures([hidden[0], ...seen, ...hidden.slice(1)], fog, NOBODY, npcs)).toEqual(plain);
    expect(seenFigures([...hidden, ...[...seen].reverse()], fog, NOBODY, npcs)).toEqual(plain);
  });

  it('counts from the shift, as the view does, and finds the way back', () => {
    const [seen] = seenFigures([figure('a', 100)], fog, NOBODY, npcs) ?? [];
    expect([seen.x, seen.y]).toEqual([100 + 3 * 512, 200 + 512]);
    expect(onWholeMap(seen, fog.shift)).toEqual({ x: 100, y: 200 });
  });

  it('shows characters of the group in the fog, but not when they are kept back', () => {
    expect(seenFigures([mira(700)], fog, MIRA, npcs)).toHaveLength(1);
    expect(seenFigures([mira(700)], fog, NOBODY, npcs)).toEqual([]);
    expect(seenFigures([{ ...mira(700), kept: true }], fog, MIRA, npcs)).toEqual([]);
  });

  it('tells nothing of an NPC players do not know, and no id of any', () => {
    const [known, hidden] = [figure('a', 100, { of: { kind: 'npc', id: 'known' } }), figure('b', 110, { of: { kind: 'npc', id: 'hidden' } })];
    expect(seenFigures([known, hidden], null, NOBODY, npcs)?.map(({ of }) => of)).toEqual([{ kind: 'named', name: 'Old Tom' }, { kind: 'unknown' }]);
  });

  it('makes no copy when it can not tell who somebody is', () => {
    expect(seenFigures([figure('a', 100, { of: { kind: 'npc', id: 'unreadable' } })], fog, NOBODY, npcs)).toBeNull();
  });

  it('gives the spot only to the group whose players may move the figure', () => {
    const others = [mira(100), figure('a', 120)];
    expect(seenFigures(others, null, MIRA, npcs)?.map(({ spot }) => spot)).toEqual([undefined, 's-mira']);
    const back = [{ ...others[0], spot: 'new' }, others[1]];
    // Moved away and back: the other group hears nothing, her own does
    expect(sameSeen(seenFigures(back, null, NOBODY, npcs) ?? [], seenFigures(others, null, NOBODY, npcs) ?? [])).toBe(true);
    expect(sameSeen(seenFigures(back, null, MIRA, npcs) ?? [], seenFigures(others, null, MIRA, npcs) ?? [])).toBe(false);
  });

  it('is always the same from the same state', () => {
    const state = [figure('b', 100), figure('a', 120), mira(700)];
    expect(sameSeen(seenFigures(state, fog, MIRA, npcs) ?? [], seenFigures(structuredClone(state), fog, MIRA, npcs) ?? [])).toBe(true);
  });

  it('gives a new tag to what nobody sees any more, and only then', () => {
    const [a, b] = [figure('a', 100), figure('b', 600)];
    const sees = (figures: readonly Figure[]) => new Set(figures.filter(groupSees(fog, NOBODY)).map(({ id }) => id));
    const before = sees([a, b]);
    const after = [{ ...a, x: 600 }, b];
    expect(retagged(after, before, sees(after), () => 'new').map(({ tag }) => tag)).toEqual(['new', 't-b']);
    // A second browser looks at the state that was stored: nothing to do
    expect(retagged(after, sees(after), sees(after), () => 'new')).toBe(after);
    expect(retagged(after, before, new Set(['a']), () => 'new')).toBe(after);
  });
});

describe('moves of players', () => {
  const isOpen = ({ x }: { x: number }) => x < 400;
  const move = (more: Partial<PlayerMove> = {}): PlayerMove => ({ characterId: 'mira', from: 's-mira', x: 300, y: 200, at: 1, ...more });
  const copy = (moves: PlayerMove[], figures = seenFigures([mira(100), figure('a', 120)], null, MIRA, npcs) ?? []): GroupCopy => ({ figures, moves, isOpen });
  const mirasPlace = (copies: GroupCopy[]) => shownFigures(copies).find(({ of }) => of.kind === 'character')?.x;

  it('shows a move before a DM role has taken it over', () => {
    expect(mirasPlace([copy([move()])])).toBe(300);
  });

  it('passes over moves into the fog, from another spot, of others and of figures that are gone', () => {
    for (const forged of [move({ x: 500 }), move({ from: 's-a' }), move({ from: '' }), move({ characterId: 'a' })]) expect(shownFigures([copy([forged])])).toEqual(shownFigures([copy([])]));
    // A copy of another group has no spot, so nothing can start from it
    const foreign = seenFigures([mira(100)], null, NOBODY, npcs) ?? [];
    expect(mirasPlace([copy([move()], foreign)])).toBe(100);
    expect(shownFigures([copy([move()], [])])).toEqual([]);
  });

  it('shows every figure once to somebody in two groups, where the latest move put it', () => {
    const own = seenFigures([mira(100), figure('a', 120)], null, MIRA, npcs) ?? [];
    const other = seenFigures([mira(100), figure('b', 130)], null, NOBODY, npcs) ?? [];
    expect(shownFigures([copy([], other), copy([], own)]).map(({ tag }) => tag)).toEqual(['t-a', 't-b', 't-mira']);
    expect(shownFigures([copy([], other), copy([], own)]).at(-1)?.spot).toBe('s-mira');
    expect(mirasPlace([copy([move({ x: 210, at: 5 })], own), copy([move({ x: 220, at: 9 })], own), copy([move({ x: 230, at: 7 })], own)])).toBe(220);
  });
});
