/**
 * Figures on maps for everyone (plan 20261227_plan_map_figures.md, section 5):
 * DM roles place and move all of them, players read what their groups see and
 * move their own characters.
 */
import { figureSource, type FogAccess } from '../fog/store';
import type { Point } from '../grid';
import type { OpenMap } from '../marksStore';
import type { FigureChange } from './changes';
import { fetchCopies, sendMove } from './client';
import type { Board, SeenFigure } from './figure';
import type { PlayerMove } from './moves';
import { openCopy, openMove, sealMove } from './seal';
import type { GroupCopy } from './seen';
import { readFigures, storeFigures, type ReadBoard } from './step';

/** Stores changes of a DM role; without any it takes players' moves over and brings all copies in line */
export const saveFigures = (access: FogAccess, open: OpenMap, changes: readonly FigureChange[]): Promise<Board> => storeFigures(access, figureSource(access, open), changes);

/** All figures of a map for a DM role, with players' moves in them; null when the map is gone */
export const loadFigures = (access: FogAccess, open: OpenMap): Promise<ReadBoard | null> => readFigures(access, figureSource(access, open));

/** Where a reader finds a copy: the map itself, or a view of it */
export interface CopySource {
  sheet: string;
  /** Base64 key with this number, null without it */
  keyOf: (number: number) => string | null;
  /** Whether this place is in sight, counted as in the copy */
  isOpen: (point: Point) => boolean;
}

export interface OpenedCopy extends GroupCopy {
  sheet: string;
  /** Seals moves on this copy */
  key: { number: number; value: string };
}

/** All copies of one map its reader gets, with the moves nobody took over yet; what can't be opened is left out and counted */
export async function loadCopies(campaignId: string, sources: readonly CopySource[]): Promise<{ copies: OpenedCopy[]; locked: number }> {
  if (sources.length === 0) return { copies: [], locked: 0 };
  const byId = new Map(sources.map((source) => [source.sheet, source]));
  const copies: OpenedCopy[] = [];
  let locked = 0;
  await Promise.all(
    (await fetchCopies(campaignId, [...byId.keys()])).map(async ({ sheet, key: number, iv, ciphertext, moves }) => {
      const source = byId.get(sheet);
      const value = source?.keyOf(number);
      const figures = value ? await openCopy(value, campaignId, sheet, { iv, ciphertext }) : null;
      if (!source || !value || !figures) return void (locked += 1);
      const made = await Promise.all(
        moves.map(async (move): Promise<PlayerMove[]> => {
          const key = source.keyOf(move.key);
          const put = key ? await openMove(key, campaignId, sheet, move.character, move) : null;
          return put ? [{ ...put, characterId: move.character, at: Date.parse(move.at) }] : [];
        }),
      );
      copies.push({ sheet, figures, moves: made.flat(), isOpen: source.isOpen, key: { number, value } });
    }),
  );
  return { copies: copies.sort((one, other) => (one.sheet < other.sheet ? -1 : 1)), locked };
}

/** The own figure in a copy a player may move it in; null without one */
export const ownFigure = ({ figures }: Pick<GroupCopy, 'figures'>, character: string): (SeenFigure & { spot: string }) | null => {
  const figure = figures.find(({ of }) => of.kind === 'character' && of.id === character);
  return figure?.spot === undefined ? null : { ...figure, spot: figure.spot };
};

/** Puts the own figure somewhere. False when the group can't see the place: nothing is sent, and it doesn't say why. */
export async function moveOwnFigure(campaignId: string, copy: OpenedCopy, character: string, { x, y }: Point): Promise<boolean> {
  const figure = ownFigure(copy, character);
  if (!figure || !copy.isOpen({ x, y })) return false;
  const sealed = await sealMove(copy.key.value, campaignId, copy.sheet, character, { from: figure.spot, x, y });
  await sendMove(campaignId, { sheet: copy.sheet, character, key: copy.key.number, iv: sealed.iv, ciphertext: sealed.ciphertext });
  return true;
}
