/**
 * What the board form starts with and where a board hangs, apart from the
 * form itself, which loads only when it opens (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8).
 */
import type { OpenShop } from '../../lib/shops';
import { boardPlaceOf, shopOfBoard, type ShowRule } from '../../lib/quests/board';
import type { OpenBoard } from '../../lib/quests/places';
import { worldPath, type WorldGraph } from '../../lib/world';

export interface BoardDraft {
  board: OpenBoard | null;
  name: string;
  worldId: string | null;
  /** Shop the board hangs in */
  shopId: string | null;
  show: ShowRule;
  /** False when the shops were not loaded yet: whether the board hangs in one is unknown */
  shopsKnown: boolean;
}

export const NEW_BOARD: BoardDraft = { board: null, name: '', worldId: null, shopId: null, show: 'place', shopsKnown: true };

export function placePath(graph: WorldGraph | null, worldId: string | null): string | null {
  if (!worldId || !graph) return null;
  const path = worldPath(graph, worldId);
  return path.length > 0 ? path.map((node) => node.payload.title).join(' › ') : null;
}

/** The form's values for a stored board */
export const boardDraftOf = (board: OpenBoard, shops: readonly OpenShop[] | null): BoardDraft => ({
  board,
  name: board.payload.name,
  worldId: boardPlaceOf(board, shops ?? []),
  shopId: shopOfBoard(board.id, shops ?? [])?.id ?? null,
  show: board.payload.show,
  shopsKnown: shops !== null,
});

/** Where a board hangs: the place, and before it the shop; a place the reader can't open is `unknown` */
export function boardPlaceLabel(graph: WorldGraph | null, board: OpenBoard, shops: readonly OpenShop[], unknown: string): string | null {
  const worldId = boardPlaceOf(board, shops);
  return [(shopOfBoard(board.id, shops) ?? shops.find((shop) => shop.id === board.payload.shopId))?.payload.name, placePath(graph, worldId) ?? (graph && worldId ? unknown : null)].filter(Boolean).join(' · ') || null;
}
