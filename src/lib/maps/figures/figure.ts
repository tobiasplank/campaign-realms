/**
 * Figures on maps (documentation/20261227_plan_map_figures.md, step 1): what
 * DM roles store of all figures of a map, and what one group gets of it.
 * Name, picture, health and turn of a fighter are never stored here, they
 * come from the fight. Pure types; storing them comes with step 2.
 */
import type { Size } from '../../srd/vocabulary';
import type { Point } from '../grid';

export const FIGURES_MAX = 200;

/** Whom a figure stands for, as DM roles know it */
export type FigureOf =
  | { kind: 'character'; id: string }
  /** An NPC of the campaign; its name and whether players know it come from its card */
  | { kind: 'npc'; id: string }
  /** Prepared for an encounter that hasn't started: players never see it before it is a fighter */
  | { kind: 'planned'; encounter: string; entry: string; name: string }
  | { kind: 'fighter'; encounter: string; pid: string }
  | { kind: 'marker'; name: string };

export interface Figure extends Point {
  /** For DM roles only; players read `tag` */
  id: string;
  /**
   * Its id in the copies, random and the same in all of them: a player in two
   * groups sees one figure. Drawn anew when nobody sees it any more
   * (`retagged`), so nobody recognizes what comes back. Stored, never
   * calculated on the way: two DM browsers have to make the same copy.
   */
  tag: string;
  of: FigureOf;
  size: Size;
  /**
   * Drawn anew each time a DM role moves it; a player's move names the one it
   * started from. Random and no counter: a number would tell how often it
   * moved unseen. Taking over a player's move leaves it as it is.
   */
  spot: string;
  /** Players don't see it, wherever it stands */
  kept?: true;
}

/** Whom it stands for, as players know it: no id of content they may not be able to read */
export type SeenOf = Extract<FigureOf, { kind: 'character' | 'fighter' }> | { kind: 'named'; name: string } | { kind: 'unknown' };

export interface SeenFigure extends Point {
  tag: string;
  of: SeenOf;
  size: Size;
  /** Only for characters of this group, whose players may move them: elsewhere a new one would tell of a move back and forth */
  spot?: string;
}

/** Whether both stand for the same one, who then stands on a map only once; markers and NPCs may be there several times */
export function sameOne(one: FigureOf, other: FigureOf): boolean {
  if (one.kind === 'character') return other.kind === 'character' && one.id === other.id;
  if (one.kind === 'fighter') return other.kind === 'fighter' && one.encounter === other.encounter && one.pid === other.pid;
  if (one.kind === 'planned') return other.kind === 'planned' && one.encounter === other.encounter && one.entry === other.entry;
  return false;
}
