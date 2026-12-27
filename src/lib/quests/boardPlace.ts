/**
 * The place of a notice board that players must not know of (hidden links,
 * 2026-12-25; the same rule as src/lib/world/links.ts). A board players read
 * must not name the id of a place kept for DM roles, because their browsers
 * decrypt the whole payload. The id then stands in a row of kind
 * 'quest_secret' (visibility 'gm') with this shape, for boards in a shop too.
 * In the board `HIDDEN_LINK` says that there is one ("unknown place").
 * `loadPlaces` puts both together for DM roles, `saveBoard` takes them apart.
 *
 * The shape differs from the hidden part of a quest (quest.ts), as with
 * 'world_secret'. The board itself always wins: a place named there counts,
 * whatever the row still says after an interrupted save.
 */
import { keyedRowId } from '../crypto/rowId';
import { UUID, isObject } from '../validate';
import { marked, splitByReaders, type Split, type VisibilityOf } from '../world/links';
import { parseQuestSecret, type QuestSecretPayload } from './quest';

export interface BoardPlacePayload {
  v: 1;
  boardId: string;
  /** Only while the place is hidden; without it the row is empty, it stays while the board exists */
  worldId?: string;
}

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export function parseBoardPlace(value: unknown): BoardPlacePayload | null {
  if (!isObject(value) || value.v !== 1 || !isId(value.boardId)) return null;
  if (Object.keys(value).some((key) => !['v', 'boardId', 'worldId'].includes(key))) return null;
  if (value.worldId !== undefined && !isId(value.worldId)) return null;
  return { v: 1, boardId: value.boardId.toLowerCase(), ...(value.worldId !== undefined ? { worldId: value.worldId.toLowerCase() } : {}) };
}

/** Every shape of a 'quest_secret' row */
export const parseQuestSecretRow = (value: unknown): QuestSecretPayload | BoardPlacePayload | null => parseQuestSecret(value) ?? parseBoardPlace(value);

export const isBoardPlace = (payload: QuestSecretPayload | BoardPlacePayload): payload is BoardPlacePayload => 'boardId' in payload;

/** Id of a new row: two browsers that hide the place at the same time write the same one */
export const boardPlaceRowId = (campaignId: string, boardId: string, dmKey: Uint8Array): Promise<string> => keyedRowId('board-place', campaignId, boardId, dmKey);

interface BoardLink {
  worldId: string | null;
}

/** Where the place of a board belongs; hidden is hidden whoever reads the board now */
export const splitBoardPlace = (worldId: string | null, stored: BoardLink | null, visibilityOf: VisibilityOf): Split<BoardLink> => marked(['worldId'], splitByReaders(['worldId'], { worldId }, stored, visibilityOf));
