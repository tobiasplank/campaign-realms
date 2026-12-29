/**
 * Figures on maps between browser and server (plan
 * 20261227_plan_map_figures.md, section 5): boards for DM roles, copies and
 * moves for everyone who may read them.
 */
import { fetchWire } from '../../api/client';
import { arr, bool, int, looseObject, nullable, obj, str } from '../../api/wire';
import { FogRequestError } from '../fog/client';
import type { SaveFigures, SendMove } from './wire';

const toError = (status: number, message: string | undefined) => new FogRequestError(status, message ?? '');
const figuresOf = (campaignId: string) => `/api/campaigns/${campaignId}/map-figures`;

const sealed = { iv: str, ciphertext: str };
const copy = { sheet: str, key: int, revision: int, ...sealed, moves: arr(obj({ id: str, character: str, key: int, at: str, ...sealed })) };
const parseList = looseObject({ boards: arr(obj({ id: str, map: str, revision: int, waiting: bool, state: str })) });
/** `shut`: made for another fog than the one in force, players don't get it */
const parseBoards = looseObject({ board: nullable(obj({ id: str, revision: int, ...sealed })), copies: arr(obj({ ...copy, shut: bool })) });
const parseCopies = looseObject({ copies: arr(obj(copy)) });
const parseMoved = looseObject({ move: str });

/** Which maps have figures, for DM roles; `waiting` where copies are behind or a player's move is open, `state` another one when keys, picture or fog changed */
export const fetchBoardList = async (campaignId: string) => (await fetchWire(figuresOf(campaignId), undefined, parseList, toError, { requireSuccess: true })).boards;
/** All figures of a map with every copy and the players' moves on it, for DM roles */
export const fetchBoard = (campaignId: string, mapId: string) => fetchWire(`${figuresOf(campaignId)}?map=${mapId}`, undefined, parseBoards, toError, { requireSuccess: true });
export type BoardState = Awaited<ReturnType<typeof fetchBoard>>;
/**
 * The copies of one map the caller may read, all in one request and as they
 * stood at one moment: somebody in two groups would otherwise see a figure
 * twice while it moves.
 */
export const fetchCopies = async (campaignId: string, sheets: readonly string[]) => (await fetchWire(`${figuresOf(campaignId)}?sheets=${sheets.join(',')}`, undefined, parseCopies, toError, { requireSuccess: true })).copies;

export const sendFigures = async (campaignId: string, step: SaveFigures): Promise<void> => void (await fetchWire(figuresOf(campaignId), { method: 'PUT', body: JSON.stringify(step) }, looseObject({}), toError, { requireSuccess: true }));
/** Answers the id of the move */
export const sendMove = async (campaignId: string, move: SendMove): Promise<string> => (await fetchWire(figuresOf(campaignId), { method: 'POST', body: JSON.stringify(move) }, parseMoved, toError, { requireSuccess: true })).move;
