import { describe, expect, it } from 'vitest';
import { coveredMask, withShape } from '../../fog/mask';
import type { Figure } from '../figure';
import { onWholeMap, type PlayerMove } from '../moves';
import { groupSees, lostSight, sameSeen, seenFigures, shownFigures, tagText, type GroupCopy, type GroupFog } from '../seen';

const figure = (id: string, x: number, more: Partial<Figure> = {}): Figure => ({ id, of: { kind: 'marker', name: id }, size: 'medium', spot: `s-${id}`, x, y: 200, ...more });
/** The left half is uncovered */
const fog: GroupFog = { mask: withShape(coveredMask({ width: 800, height: 400 }), { kind: 'box', from: { x: 0, y: 0 }, to: { x: 400, y: 400 } }, true), shift: { x: 3, y: 1 } };
const NOBODY = new Set<string>();
const MIRA = new Set(['mira']);
const mira = (x: number) => figure('mira', x, { of: { kind: 'character', id: 'mira' } });
/** Stands for the keyed calculation */
const tag = (sheet: string) => (one: Figure) => tagText(one, sheet);
const A = tag('A');
const npcs = new Map<string, string | null>([['known', 'Old Tom'], ['hidden', null]]);

describe('what a group sees of the figures', () => {
  it('is the same whatever stands in the fog or is kept back', () => {
    const seen = [figure('a', 100), mira(150)];
    const plain = seenFigures(seen, fog, NOBODY, npcs, A);
    const hidden = [
      figure('0', 600),
      figure('zz', 620, { of: { kind: 'fighter', encounter: 'e', pid: 'p' } }),
      figure('kept', 120, { kept: true }),
      figure('plan', 130, { of: { kind: 'planned', encounter: 'e', entry: '1', name: 'Goblin 3' } }),
      figure('gone', 640, { of: { kind: 'npc', id: 'unreadable' } }),
    ];
    expect(plain).toHaveLength(2);
    expect(seenFigures([hidden[0], ...seen, ...hidden.slice(1)], fog, NOBODY, npcs, A)).toEqual(plain);
    expect(seenFigures([...hidden, ...[...seen].reverse()], fog, NOBODY, npcs, A)).toEqual(plain);
  });

  it('counts from the shift, as the view does, and finds the way back', () => {
    const [seen] = seenFigures([figure('a', 100)], fog, NOBODY, npcs, A) ?? [];
    expect([seen.x, seen.y]).toEqual([100 + 3 * 512, 200 + 512]);
    expect(onWholeMap(seen, fog.shift)).toEqual({ x: 100, y: 200 });
  });

  it('shows characters of the group in the fog, but not when they are kept back', () => {
    expect(seenFigures([mira(700)], fog, MIRA, npcs, A)).toHaveLength(1);
    expect(seenFigures([mira(700)], fog, NOBODY, npcs, A)).toEqual([]);
    expect(seenFigures([{ ...mira(700), kept: true }], fog, MIRA, npcs, A)).toEqual([]);
  });

  it('tells nothing of an NPC players do not know, and no id of any', () => {
    const [known, hidden] = [figure('a', 100, { of: { kind: 'npc', id: 'known' } }), figure('b', 110, { of: { kind: 'npc', id: 'hidden' } })];
    expect(seenFigures([known, hidden], null, NOBODY, npcs, A)?.map(({ of }) => of)).toEqual([{ kind: 'named', name: 'Old Tom' }, { kind: 'unknown' }]);
  });

  it('makes no copy when it can not tell who somebody is', () => {
    expect(seenFigures([figure('a', 100, { of: { kind: 'npc', id: 'unreadable' } })], fog, NOBODY, npcs, A)).toBeNull();
  });

  it('gives the spot only to the group whose players may move the figure', () => {
    const others = [mira(100), figure('a', 120)];
    expect(seenFigures(others, null, MIRA, npcs, A)?.map(({ spot }) => spot)).toEqual(['s-mira', undefined]);
    const back = [{ ...others[0], spot: 'new' }, others[1]];
    // Moved away and back: the other group hears nothing, her own does
    expect(sameSeen(seenFigures(back, null, NOBODY, npcs, A) ?? [], seenFigures(others, null, NOBODY, npcs, A) ?? [])).toBe(true);
    expect(sameSeen(seenFigures(back, null, MIRA, npcs, A) ?? [], seenFigures(others, null, MIRA, npcs, A) ?? [])).toBe(false);
  });

  it('is always the same from the same state', () => {
    const state = [figure('b', 100), figure('a', 120), mira(700)];
    expect(sameSeen(seenFigures(state, fog, MIRA, npcs, A) ?? [], seenFigures(structuredClone(state), fog, MIRA, npcs, A) ?? [])).toBe(true);
  });

  it('gives a figure that comes back a new tag, and no other group hears of it', () => {
    const [a, b] = [figure('a', 100), figure('b', 600)];
    const sees = groupSees(fog, NOBODY);
    const copy = seenFigures([a, b], fog, NOBODY, npcs, A) ?? [];
    const away = [{ ...a, x: 600 }, b];
    const lost = lostSight(away, 'A', copy, A, sees);
    expect(lost).toEqual([{ ...away[0], lost: { A: 1 } }, b]);
    // The second browser finds the new copy: nothing is counted again
    expect(lostSight(lost, 'A', seenFigures(lost, fog, NOBODY, npcs, A) ?? [], A, sees)).toBe(lost);
    const back = [{ ...lost[0], x: 100 }, b];
    expect(seenFigures(back, fog, NOBODY, npcs, A)?.map((one) => one.tag)).toEqual(['A|a|1']);
    // A group that saw it all the time gets the very same copy as if nobody had lost it
    expect(seenFigures(lost, null, NOBODY, npcs, tag('B'))).toEqual(seenFigures(away, null, NOBODY, npcs, tag('B')));
  });

  it('counts nothing while a group still sees it, and nothing for those everybody knows', () => {
    const state = [figure('a', 100), mira(100), figure('f', 110, { of: { kind: 'fighter', encounter: 'e', pid: 'p' } })];
    const copy = seenFigures(state, fog, NOBODY, npcs, A) ?? [];
    expect(copy.map((one) => one.tag)).toEqual([undefined, undefined, 'A|a|0']);
    expect(lostSight(state, 'A', copy, A, groupSees(fog, NOBODY))).toBe(state);
    const away = [state[0], { ...state[1], x: 700 }, { ...state[2], x: 700 }];
    expect(lostSight(away, 'A', copy, A, groupSees(fog, NOBODY))).toBe(away);
  });
});

describe('moves of players', () => {
  const isOpen = ({ x }: { x: number }) => x < 400;
  const move = (more: Partial<PlayerMove> = {}): PlayerMove => ({ characterId: 'mira', from: 's-mira', x: 300, y: 200, at: 1, ...more });
  const copy = (moves: PlayerMove[], figures = seenFigures([mira(100), figure('a', 120)], null, MIRA, npcs, A) ?? []): GroupCopy => ({ figures, moves, isOpen });
  const mirasPlace = (copies: GroupCopy[]) => shownFigures(copies).find(({ of }) => of.kind === 'character')?.x;

  it('shows a move before a DM role has taken it over', () => {
    expect(mirasPlace([copy([move()])])).toBe(300);
  });

  it('passes over moves into the fog, from another spot, of others and of figures that are gone', () => {
    for (const forged of [move({ x: 500 }), move({ from: 's-a' }), move({ from: '' }), move({ characterId: 'a' })]) expect(shownFigures([copy([forged])])).toEqual(shownFigures([copy([])]));
    // A copy of another group has no spot, so nothing can start from it
    const foreign = seenFigures([mira(100)], null, NOBODY, npcs, A) ?? [];
    expect(mirasPlace([copy([move()], foreign)])).toBe(100);
    expect(shownFigures([copy([move()], [])])).toEqual([]);
  });

  it('shows every figure once to somebody in two groups, where the latest move put it', () => {
    const own = seenFigures([mira(100), figure('a', 120)], null, MIRA, npcs, A) ?? [];
    const other = seenFigures([mira(100), figure('b', 130), figure('a', 120)], null, NOBODY, npcs, tag('B')) ?? [];
    expect(shownFigures([copy([], other), copy([], own)]).map((one) => one.tag)).toEqual([undefined, 'B|a|0', 'B|b|0']);
    expect(shownFigures([copy([], other), copy([], own)]).find(({ spot }) => spot)?.spot).toBe('s-mira');
    expect(mirasPlace([copy([move({ x: 210, at: 5 })], own), copy([move({ x: 220, at: 9 })], own), copy([move({ x: 230, at: 7 })], own)])).toBe(220);
  });

  it('keeps two figures alike on one spot, also with two copies', () => {
    const two = [figure('1', 120, { of: { kind: 'npc', id: 'hidden' } }), figure('2', 120, { of: { kind: 'npc', id: 'hidden' } })];
    const one = seenFigures(two, null, NOBODY, npcs, A) ?? [];
    const other = seenFigures(two, null, NOBODY, npcs, tag('B')) ?? [];
    expect(shownFigures([copy([], one)])).toHaveLength(2);
    expect(shownFigures([copy([], one), copy([], other)])).toHaveLength(2);
    expect(shownFigures([copy([], one.slice(1)), copy([], other)])).toHaveLength(2);
  });
});
