/**
 * What a group gets of the figures of a map (plan
 * 20261227_plan_map_figures.md, sections 5.1 to 5.4). Two rules hold here:
 * two maps that differ only in what these players don't see, or only in what
 * another group sees, give the same copy, and the same figures, fog and cards always give the same copy, so
 * two DM browsers never save against each other. Pure.
 */
import { clip } from '../../validate';
import type { Point } from '../grid';
import { showsPoint, shownCells, type FogMask } from '../fog/mask';
import type { FogShift } from '../fog/viewTiles';
import type { Board, Figure, FigureOf, SeenFigure, SeenOf } from './figure';
import { movedFigure, onCopy, type PlayerMove } from './moves';

/** Fog over the map as a group sees it; null for a map without fog */
export interface GroupFog {
  mask: FogMask;
  shift: FogShift;
}

/** Names of NPCs players know, null for those they don't; an NPC whose card couldn't be read is missing */
export type KnownNpcs = ReadonlyMap<string, string | null>;

/** Which figures a group sees. `own` are its player characters, whose figures show also where fog lies. */
export function groupSees(fog: GroupFog | null, own: ReadonlySet<string>): (figure: Figure) => boolean {
  const shown = fog && shownCells(fog.mask);
  return ({ kept, of, x, y }) => {
    if (kept || of.kind === 'planned') return false;
    return !fog || !shown || showsPoint(fog.mask, shown, { x, y }) || (of.kind === 'character' && own.has(of.id));
  };
}

const SHOWN_NAME_MAX = 60;
/** A name in a copy: short and without characters that grow when they are stored, so that 200 of them always fit into the largest row */
const named = (name: string): SeenOf => {
  const shown = clip(name.replace(/[\p{Cc}\p{Cs}]+/gu, ' '), SHOWN_NAME_MAX);
  return shown ? { kind: 'named', name: shown } : { kind: 'unknown' };
};

/** Undefined when it can't be said */
function seenOf(of: FigureOf, npcs: KnownNpcs): SeenOf | undefined {
  if (of.kind === 'character' || of.kind === 'fighter') return of;
  if (of.kind === 'marker') return named(of.name);
  if (of.kind === 'planned') return undefined;
  const name = npcs.get(of.id);
  return name === undefined ? undefined : name === null ? { kind: 'unknown' } : named(name);
}

/** Whether players know who it is, so that its copies need no tag */
const isKnown = (of: FigureOf | SeenOf): of is Extract<FigureOf, { kind: 'character' | 'fighter' }> => of.kind === 'character' || of.kind === 'fighter';

/**
 * What the tag of a figure in one copy is calculated from, with a key only DM
 * roles have (`tagsOf`, seal.ts). Always the same for the same state, another
 * one in every copy, and a new one when it comes back into sight.
 */
export const tagText = ({ id, lost }: Pick<Figure, 'id' | 'lost'>, sheet: string, begun: Board['begun']): string => `${sheet}|${begun[sheet] ?? 0}|${id}|${lost?.[sheet] ?? 0}`;

/** Its place in a copy and in a list: who it is, or its tag */
export const seenKey = ({ of, tag }: Pick<SeenFigure, 'of' | 'tag'>): string => (of.kind === 'character' ? `c|${of.id}` : of.kind === 'fighter' ? `f|${of.encounter}|${of.pid}` : `t|${tag ?? ''}`);

/** The copy of a group; null when a figure it sees can't be told, then this browser stores none. `tagOf` gives the tags of this copy. */
export function seenFigures(figures: readonly Figure[], fog: GroupFog | null, own: ReadonlySet<string>, npcs: KnownNpcs, tagOf: (figure: Figure) => string): SeenFigure[] | null {
  const seen: SeenFigure[] = [];
  for (const figure of figures.filter(groupSees(fog, own))) {
    const of = seenOf(figure.of, npcs);
    if (!of) return null;
    const { size, spot } = figure;
    seen.push({ ...(isKnown(of) ? {} : { tag: tagOf(figure) }), of, size, ...onCopy(figure, fog?.shift), ...(of.kind === 'character' && own.has(of.id) ? { spot } : {}) });
  }
  return seen.sort(byKey);
}

/** From here on a copy counts as begun anew instead: every tag in it changes once, and the counts stay short (`board.ts`) */
export const LOST_MAX = 9_999;

/** The board when a copy begins where there was none: everything in it is new to its players */
export const withBeginning = ({ figures, begun }: Board, sheet: string): Board => ({
  begun: { ...begun, [sheet]: (begun[sheet] ?? 0) + 1 },
  figures: figures.map((figure) => {
    if (figure.lost?.[sheet] === undefined) return figure;
    const { lost: { [sheet]: _, ...lost }, ...rest } = figure;
    return Object.keys(lost).length > 0 ? { ...rest, lost } : rest;
  }),
});

/**
 * Counts for one group which figures it loses: those whose tag stands in the
 * copy in force and that it doesn't see any more. The copy itself is asked,
 * not the state before, so it also holds after an older page stored fog alone.
 */
export function lostSight(board: Board, sheet: string, copy: readonly SeenFigure[], tagOf: (figure: Figure) => string, sees: (figure: Figure) => boolean): Board {
  const there = new Set(copy.flatMap(({ tag }) => (tag === undefined ? [] : [tag])));
  if (there.size === 0) return board;
  const lost = new Set(board.figures.filter((figure) => !isKnown(figure.of) && !sees(figure) && there.has(tagOf(figure))));
  if (lost.size === 0) return board;
  if ([...lost].some((figure) => (figure.lost?.[sheet] ?? 0) >= LOST_MAX)) return withBeginning(board, sheet);
  return { ...board, figures: board.figures.map((figure) => (lost.has(figure) ? { ...figure, lost: { ...figure.lost, [sheet]: (figure.lost?.[sheet] ?? 0) + 1 } } : figure)) };
}

const byKey = (one: SeenFigure, other: SeenFigure): number => (seenKey(one) < seenKey(other) ? -1 : 1);

function sameOf(one: SeenOf, other: SeenOf): boolean {
  if (one.kind === 'character') return other.kind === 'character' && one.id === other.id;
  if (one.kind === 'fighter') return other.kind === 'fighter' && one.encounter === other.encounter && one.pid === other.pid;
  return one.kind === 'named' ? other.kind === 'named' && one.name === other.name : other.kind === 'unknown';
}

/** Whether players would see no difference: then nothing is stored and nobody hears of a change */
export const sameSeen = (one: readonly SeenFigure[], other: readonly SeenFigure[]): boolean =>
  one.length === other.length &&
  one.every((figure, index) => {
    const twin = other[index];
    return figure.tag === twin.tag && figure.x === twin.x && figure.y === twin.y && figure.size === twin.size && figure.spot === twin.spot && sameOf(figure.of, twin.of);
  });

/** What somebody gets of one group: the figures, the players' moves and what the group can see */
export interface GroupCopy {
  figures: readonly SeenFigure[];
  moves: readonly PlayerMove[];
  isOpen: (point: Point) => boolean;
}

/** Two copies don't say that a figure without a name is the same one; who and where it is does */
const lookOf = ({ of, size, x, y }: SeenFigure): string => JSON.stringify([of.kind === 'named' ? of.name : null, size, x, y]);

/**
 * All a reader sees, with the players' moves nobody has taken over yet.
 * Somebody in two groups gets two copies, which count from the same point:
 * every figure shows once, two alike on one spot stay two, and the latest
 * move counts, whichever group it was made in.
 */
export function shownFigures(copies: readonly GroupCopy[]): SeenFigure[] {
  const all = new Map<string, SeenFigure>();
  const alike = new Map<string, number>();
  for (const { figures } of copies) {
    const here = new Map<string, number>();
    for (const figure of figures) {
      const key = seenKey(figure);
      if (isKnown(figure.of)) {
        // Only the copy of its own group carries the spot
        if (all.get(key)?.spot === undefined) all.set(key, figure);
        continue;
      }
      const look = lookOf(figure);
      const count = (here.get(look) ?? 0) + 1;
      here.set(look, count);
      if (count <= (alike.get(look) ?? 0)) continue;
      alike.set(look, count);
      all.set(key, figure);
    }
  }
  const moves = copies
    .flatMap(({ figures, moves: made, isOpen }) => made.flatMap((move) => {
      const figure = movedFigure(figures, move, isOpen);
      return figure ? [{ key: seenKey(figure), move }] : [];
    }))
    .sort((one, other) => one.move.at - other.move.at);
  for (const { key, move } of moves) {
    const figure = all.get(key);
    if (figure) all.set(key, { ...figure, x: move.x, y: move.y });
  }
  return [...all.values()].sort(byKey);
}
