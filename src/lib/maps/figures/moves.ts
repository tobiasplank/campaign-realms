/**
 * Moves players made with the figures of their own characters (plan
 * 20261227_plan_map_figures.md, sections 5.2 to 5.4): which count, and how the
 * browser of a DM role takes them over. Pure.
 */
import type { Point } from '../grid';
import { TILE_EDGE } from '../tiles';
import type { FogShift } from '../fog/viewTiles';
import type { Figure, FigureOf, SeenOf } from './figure';

const NO_SHIFT: FogShift = { x: 0, y: 0 };
/** Thousandths of a pixel: positions stay short, and the way to a copy and back gives the same one */
export const rounded = (value: number): number => Math.round(value * 1000) / 1000 + 0;
/** Where a point of the whole map lies in the copies, which all count from the common shift, and the other way */
export const onCopy = ({ x, y }: Point, shift: FogShift = NO_SHIFT): Point => ({ x: rounded(x + shift.x * TILE_EDGE), y: rounded(y + shift.y * TILE_EDGE) });
export const onWholeMap = ({ x, y }: Point, shift: FogShift = NO_SHIFT): Point => ({ x: rounded(x - shift.x * TILE_EDGE), y: rounded(y - shift.y * TILE_EDGE) });

/** Where a player put the figure of their own character */
export interface PlayerMove extends Point {
  /** From the row, where the server checked its owner; never from what the player sealed */
  characterId: string;
  /** `SeenFigure.spot` it started from */
  from: string;
  /** Milliseconds, from the row */
  at: number;
}

/**
 * The figure a move is for, or null when it doesn't count: the character has
 * no figure here, a DM role moved it in the meantime, or the group can't see
 * the place. Every reader asks this, so a forged move changes nothing. The
 * spot has to be the very same; there is no order between two of them.
 */
export function movedFigure<T extends { of: FigureOf | SeenOf; spot?: string }>(figures: readonly T[], move: PlayerMove, isOpen: (point: Point) => boolean): T | null {
  const figure = figures.find(({ of }) => of.kind === 'character' && of.id === move.characterId);
  return figure && figure.spot === move.from && isOpen(move) ? figure : null;
}

/** A move as a DM role's browser finds it */
export interface OpenMove extends Pick<PlayerMove, 'characterId' | 'at'> {
  id: string;
  /** Null when it is broken, though the key is there; 'locked' when this browser has no key for it */
  put: Pick<PlayerMove, 'from' | 'x' | 'y'> | 'locked' | null;
}

/** The moves of one group, with what tells whether they count */
export interface GroupMoves {
  /** The view, or the map itself without fog */
  sheet: string;
  /** Its player characters */
  own: ReadonlySet<string>;
  /** Asked with a point as the copy counts it */
  isOpen: (point: Point) => boolean;
  moves: readonly OpenMove[];
  /** Of the view; none for the map itself */
  shift?: FogShift;
}

export interface TakenMove {
  sheet: string;
  character: string;
  move: string;
}

/**
 * All figures with the open moves in them, and every move this settles. Each
 * save begins with it, from freshly loaded moves; the result is never kept
 * for a second try, or an older move could undo a newer one. Of a character
 * in two groups the latest move that counts wins, and all of its moves go
 * together. One this browser can't read leaves them all to another browser.
 */
export function takenOver(figures: readonly Figure[], groups: readonly GroupMoves[]): { figures: readonly Figure[]; taken: TakenMove[] } {
  const all = groups.flatMap((group) => group.moves.map((move) => ({ group, move })));
  const locked = new Set(all.filter(({ move }) => move.put === 'locked').map(({ move }) => move.characterId));
  const readable = all.filter(({ move }) => !locked.has(move.characterId)).sort((one, other) => one.move.at - other.move.at || (one.move.id < other.move.id ? -1 : 1));
  const spots = new Map<string, Point>();
  for (const { group, move } of readable) {
    if (!move.put || move.put === 'locked' || !group.own.has(move.characterId)) continue;
    const figure = movedFigure(figures.filter(({ kept }) => !kept), { ...move.put, characterId: move.characterId, at: move.at }, group.isOpen);
    if (figure) spots.set(figure.id, onWholeMap(move.put, group.shift));
  }
  const moved = figures.some(({ id, x, y }) => spots.has(id) && (spots.get(id)?.x !== x || spots.get(id)?.y !== y));
  return {
    // The spot stays: the player's next move may have started already
    figures: moved ? figures.map((figure) => ({ ...figure, ...spots.get(figure.id) })) : figures,
    taken: readable.map(({ group, move }) => ({ sheet: group.sheet, character: move.characterId, move: move.id })),
  };
}
