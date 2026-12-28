/**
 * Changes of single figures (plan 20261227_plan_map_figures.md, section 5.2).
 * All figures of a map are stored together, so a browser never sends "this is
 * the new state" without having made it from the one in force: it keeps its
 * change and applies it again when somebody else was faster. Two people who
 * move different figures never undo each other, and applying a change twice
 * (the answer to a save got lost) does nothing more. Moves of players are no
 * such change: `takenOver` (moves.ts) reads them anew before every try. Pure.
 */
import type { Size } from '../../srd/vocabulary';
import type { Point } from '../grid';
import { FIGURES_MAX, sameOne, type Figure } from './figure';
import { rounded } from './moves';

export type FigureChange =
  | { do: 'place'; figures: readonly Figure[] }
  /** `spot` is drawn once per change, for all figures it moves. With `only`, a figure stays if it isn't where that move put it any more, whoever moved it ("Undo") */
  | { do: 'move'; spot: string; to: readonly (Point & { id: string; only?: Point & { spot: string } })[] }
  | { do: 'show'; ids: readonly string[] }
  | { do: 'keep'; ids: readonly string[] }
  | { do: 'size'; ids: readonly string[]; size: Size }
  | { do: 'drop'; ids: readonly string[] };

function placed(figures: readonly Figure[], added: readonly Figure[]): Figure[] {
  const next = [...figures];
  for (const given of added) {
    const figure = { ...given, x: rounded(given.x), y: rounded(given.y) };
    if (next.some(({ id }) => id === figure.id)) continue;
    // Another DM role placed the same character a moment ago: it moves, there are never two of it
    const there = next.findIndex((other) => sameOne(other.of, figure.of));
    if (there >= 0) next[there] = { ...figure, id: next[there].id, ...(next[there].lost ? { lost: next[there].lost } : {}), ...(next[there].kept ? { kept: true } : {}), ...(next[there].npc ? { npc: next[there].npc } : {}) };
    else next.push(figure);
  }
  return next;
}

/** The figures after a change. Figures that are gone by now are left out. The same list when nothing changes. */
export function changed(figures: readonly Figure[], change: FigureChange): readonly Figure[] {
  if (change.do === 'place') {
    const next = placed(figures, change.figures);
    return next.length === figures.length && next.every((figure, index) => figure === figures[index]) ? figures : next;
  }
  if (change.do === 'drop') {
    const kept = figures.filter(({ id }) => !change.ids.includes(id));
    return kept.length === figures.length ? figures : kept;
  }
  let other = false;
  const next = figures.map((figure): Figure => {
    const after = one(figure, change);
    if (after !== figure) other = true;
    return after;
  });
  return other ? next : figures;
}

function one(figure: Figure, change: Exclude<FigureChange, { do: 'place' | 'drop' }>): Figure {
  if (change.do === 'move') {
    const to = change.to.find(({ id }) => id === figure.id);
    if (to?.only && (figure.spot !== to.only.spot || figure.x !== rounded(to.only.x) || figure.y !== rounded(to.only.y))) return figure;
    return to && figure.spot !== change.spot ? { ...figure, x: rounded(to.x), y: rounded(to.y), spot: change.spot } : figure;
  }
  if (!change.ids.includes(figure.id)) return figure;
  if (change.do === 'size') return figure.size === change.size ? figure : { ...figure, size: change.size };
  if ((figure.kept === true) === (change.do === 'keep')) return figure;
  const { kept: _, ...shown } = figure;
  return change.do === 'keep' ? { ...shown, kept: true } : shown;
}

/** Whether a change needs more figures than a map can hold; taking off and moving always work */
export const tooMany = (figures: readonly Figure[], change: FigureChange): boolean => change.do === 'place' && changed(figures, change).length > Math.max(FIGURES_MAX, figures.length);

/**
 * What takes a change back, made from the figures before it: again changes of
 * single figures, so "Undo" leaves alone what others did since. `mark` draws
 * new marks: the way back is a move too, and a figure that comes back is a
 * new one for players, so it gets a new id as well.
 */
export function undoing(before: readonly Figure[], change: FigureChange, mark: () => string): FigureChange[] {
  const ids = change.do === 'place' ? change.figures.map(({ id }) => id) : change.do === 'move' ? change.to.map(({ id }) => id) : change.ids;
  const had = before.filter(({ id }) => ids.includes(id));
  const put = (id: string) => {
    const to = change.do === 'move' ? change.to.find((other) => other.id === id) : undefined;
    return to && change.do === 'move' ? { x: to.x, y: to.y, spot: change.spot } : undefined;
  };
  switch (change.do) {
    case 'place': {
      const moved = before.filter((figure) => change.figures.some((added) => added.id !== figure.id && sameOne(added.of, figure.of)));
      const added = change.figures.filter((figure) => !before.some((other) => other.id === figure.id || sameOne(other.of, figure.of)));
      return [
        ...(added.length ? [{ do: 'drop', ids: added.map(({ id }) => id) } as const] : []),
        ...moved.map(({ id, x, y, of }): FigureChange => ({ do: 'move', spot: mark(), to: [{ id, x, y, only: change.figures.find((other) => sameOne(other.of, of)) }] })),
      ];
    }
    case 'drop':
      return had.length ? [{ do: 'place', figures: had.map((figure) => ({ ...figure, id: mark(), spot: mark() })) }] : [];
    case 'move':
      return had.length ? [{ do: 'move', spot: mark(), to: had.map(({ id, x, y }) => ({ id, x, y, only: put(id) })) }] : [];
    case 'size':
      return [...new Set(had.map(({ size }) => size))].map((size) => ({ do: 'size', size, ids: had.filter((figure) => figure.size === size).map(({ id }) => id) }));
    case 'show':
    case 'keep': {
      const other = had.filter(({ kept }) => (kept === true) !== (change.do === 'keep')).map(({ id }) => id);
      return other.length ? [{ do: change.do === 'keep' ? 'show' : 'keep', ids: other }] : [];
    }
  }
}
