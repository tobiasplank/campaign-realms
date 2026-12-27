/**
 * What a group gets of the figures of a map (plan
 * 20261227_plan_map_figures.md, sections 5.1 to 5.4). Two rules hold here:
 * two maps that differ only in figures these players don't see give the same
 * copy, and the same figures, fog and cards always give the same copy, so
 * two DM browsers never save against each other. Pure.
 */
import type { Point } from '../grid';
import { TILE_EDGE } from '../tiles';
import { showsPoint, shownCells, type FogMask } from '../fog/mask';
import type { FogShift } from '../fog/viewTiles';
import type { Figure, FigureOf, SeenFigure, SeenOf } from './figure';

/** Fog over the map as a group sees it; null for a map without fog */
export interface GroupFog {
  mask: FogMask;
  shift: FogShift;
}

/** Names of NPCs players know, null for those they don't; an NPC whose card couldn't be read is missing */
export type KnownNpcs = ReadonlyMap<string, string | null>;

const NO_SHIFT: FogShift = { x: 0, y: 0 };
const rounded = (value: number): number => Math.round(value * 1000) / 1000 + 0;

/** Which figures a group sees. `own` are its player characters, whose figures show also where fog lies. */
export function groupSees(fog: GroupFog | null, own: ReadonlySet<string>): (figure: Figure) => boolean {
  const shown = fog && shownCells(fog.mask);
  return ({ kept, of, x, y }) => {
    if (kept || of.kind === 'planned') return false;
    return !fog || !shown || showsPoint(fog.mask, shown, { x, y }) || (of.kind === 'character' && own.has(of.id));
  };
}

/** Undefined when it can't be said */
function seenOf(of: FigureOf, npcs: KnownNpcs): SeenOf | undefined {
  if (of.kind === 'character' || of.kind === 'fighter') return of;
  if (of.kind === 'marker') return { kind: 'named', name: of.name };
  if (of.kind === 'planned') return undefined;
  const name = npcs.get(of.id);
  return name === undefined ? undefined : name === null ? { kind: 'unknown' } : { kind: 'named', name };
}

/** The copy of a group; null when a figure it sees can't be told, then this browser stores none */
export function seenFigures(figures: readonly Figure[], fog: GroupFog | null, own: ReadonlySet<string>, npcs: KnownNpcs): SeenFigure[] | null {
  const seen: SeenFigure[] = [];
  const { x: shiftX, y: shiftY } = fog?.shift ?? NO_SHIFT;
  for (const figure of figures.filter(groupSees(fog, own))) {
    const of = seenOf(figure.of, npcs);
    if (!of) return null;
    const { tag, size, spot, x, y } = figure;
    seen.push({ tag, of, size, x: rounded(x + shiftX * TILE_EDGE), y: rounded(y + shiftY * TILE_EDGE), ...(of.kind === 'character' && own.has(of.id) ? { spot } : {}) });
  }
  return seen.sort((one, other) => (one.tag < other.tag ? -1 : 1));
}

/**
 * New tags for figures some group saw before a step and none sees after it.
 * One tag serves all groups, so it stays while another group still sees the
 * figure: a new one would tell that group what the first one lost.
 */
export function retagged(figures: readonly Figure[], seenBefore: ReadonlySet<string>, seenNow: ReadonlySet<string>, mark: () => string): readonly Figure[] {
  if (!figures.some(({ id }) => seenBefore.has(id) && !seenNow.has(id))) return figures;
  return figures.map((figure) => (seenBefore.has(figure.id) && !seenNow.has(figure.id) ? { ...figure, tag: mark() } : figure));
}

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

/** What somebody gets of one group: the figures, the players' moves and what the group can see */
export interface GroupCopy {
  figures: readonly SeenFigure[];
  moves: readonly PlayerMove[];
  isOpen: (point: Point) => boolean;
}

/**
 * All a reader sees, with the players' moves nobody has taken over yet.
 * Somebody in two groups gets two copies: every figure shows once, and the
 * latest move counts, whichever group it was made in.
 */
export function shownFigures(copies: readonly GroupCopy[]): SeenFigure[] {
  const all = new Map<string, SeenFigure>();
  for (const figure of copies.flatMap((copy) => copy.figures)) {
    const other = all.get(figure.tag);
    // Only the copy of its own group carries the spot
    if (!other || (other.spot === undefined && figure.spot !== undefined)) all.set(figure.tag, figure);
  }
  const moves = copies
    .flatMap(({ figures, moves: made, isOpen }) => made.flatMap((move) => {
      const figure = movedFigure(figures, move, isOpen);
      return figure ? [{ tag: figure.tag, move }] : [];
    }))
    .sort((one, other) => one.move.at - other.move.at);
  for (const { tag, move } of moves) {
    const figure = all.get(tag);
    if (figure) all.set(tag, { ...figure, x: move.x, y: move.y });
  }
  return [...all.values()].sort((one, other) => (one.tag < other.tag ? -1 : 1));
}

/** Where a point of a group's copy lies on the whole map */
export const onWholeMap = ({ x, y }: Point, shift: FogShift = NO_SHIFT): Point => ({ x: rounded(x - shift.x * TILE_EDGE), y: rounded(y - shift.y * TILE_EDGE) });
