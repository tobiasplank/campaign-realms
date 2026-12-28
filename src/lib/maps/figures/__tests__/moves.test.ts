import { describe, expect, it } from 'vitest';
import { changed } from '../changes';
import type { Figure } from '../figure';
import { onCopy, takenOver, type GroupMoves, type OpenMove } from '../moves';

const figure = (id: string, more: Partial<Figure> = {}): Figure => ({ id, of: { kind: 'character', id: `c-${id}` }, size: 'medium', spot: `s-${id}`, x: 0, y: 0, ...more });
const [a, b] = [figure('a'), figure('b')];
const move = (id: string, x: number, more: Partial<OpenMove> = {}): OpenMove => ({ id, characterId: 'c-a', at: 1, put: { from: 's-a', x, y: 0 }, ...more });
const group = (moves: OpenMove[], sheet = 'A', own = ['c-a', 'c-b']): GroupMoves => ({ sheet, own: new Set(own), isOpen: ({ x }) => x < 5000, moves });

describe('taking over moves of players', () => {
  it('puts the figure there, leaves its spot and names the move', () => {
    expect(takenOver([a, b], [group([move('1', 30)])])).toEqual({ figures: [{ ...a, x: 30 }, b], taken: [{ sheet: 'A', character: 'c-a', move: '1' }] });
    const same = [a, b];
    expect(takenOver(same, [group([])])).toEqual({ figures: same, taken: [] });
    expect(takenOver(same, [group([])]).figures).toBe(same);
  });

  it('refuses what does not count, but settles it too', () => {
    const forged: OpenMove[] = [move('1', 9000), move('1', 30, { put: { from: 'older', x: 30, y: 0 } }), move('1', 30, { put: null }), move('1', 30, { characterId: 'c-gone' })];
    for (const one of forged) {
      const { figures, taken } = takenOver([a, b], [group([one])]);
      expect(figures).toEqual([a, b]);
      expect(taken).toHaveLength(1);
    }
    expect(takenOver([a], [group([move('1', 30)], 'A', ['c-b'])]).figures).toEqual([a]);
    expect(takenOver([{ ...a, kept: true }], [group([move('1', 30)])]).figures).toEqual([{ ...a, kept: true }]);
  });

  it('lets the latest move of a character in two groups win and names both', () => {
    for (const groups of [[group([move('1', 30, { at: 9 })]), group([move('2', 50, { at: 5 })], 'B')], [group([move('2', 50, { at: 5 })], 'B'), group([move('1', 30, { at: 9 })])]]) {
      const { figures, taken } = takenOver([a], groups);
      expect(figures[0].x).toBe(30);
      expect(taken.map((one) => one.move).sort()).toEqual(['1', '2']);
    }
  });

  it('leaves all moves of a character alone when one of them needs another key', () => {
    const { figures, taken } = takenOver([a, b], [group([move('1', 30)]), group([move('2', 50, { put: 'locked' }), move('3', 60, { characterId: 'c-b', put: { from: 's-b', x: 60, y: 0 } })], 'B')]);
    expect(figures).toEqual([a, { ...b, x: 60 }]);
    expect(taken.map((one) => one.move)).toEqual(['3']);
  });

  it('counts from the common shift', () => {
    const at = onCopy({ x: 30, y: 40 }, { x: 2, y: 1 });
    expect(takenOver([a], [{ ...group([move('1', 0, { put: { from: 's-a', ...at } })]), shift: { x: 2, y: 1 } }]).figures[0]).toMatchObject({ x: 30, y: 40 });
  });

  it('a second try reads the moves again, so an older one never wins', () => {
    const own = { do: 'move', spot: 'n', to: [{ id: 'b', x: 7, y: 7 }] } as const;
    // First try with move 1 was refused; meanwhile somebody took over 1, and the player made 2
    const inForce = takenOver([a, b], [group([move('1', 30)])]).figures;
    const again = changed(takenOver(inForce, [group([move('2', 50, { at: 2 })])]).figures, own);
    expect(again.map(({ x }) => x)).toEqual([50, 7]);
  });
});
