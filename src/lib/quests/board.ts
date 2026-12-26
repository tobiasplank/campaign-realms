/**
 * Quest boards (plan 20261219_plan_ui_feedback_round, F3): payload of
 * campaign content of kind 'quest_board', its strict parser and who sees a board
 * or shop "by place".
 *
 * - A board has a name, a place (world node, or none) and a `show` rule:
 *   'place' (default) for the characters at that place or at a place inside
 *   it, 'always' for everyone, 'hidden' for DM roles only. Shops take the
 *   same rule (`ShopPayload.show`).
 * - A board may hang in a shop. Which one stands in the shop's DM row
 *   (`ShopSecretPayload.boards`); `worldId` is then the shop's place, which
 *   `reconcilePlaces` keeps in line when the shop moves. The board itself
 *   names the shop (`shopId`) only while everyone who reads the board reads
 *   the shop too (`namedShopOf`), so nobody learns of a hidden shop, and no
 *   shop tells of a hidden board. A shop itself is never a board.
 * - Whereabouts (`src/lib/world/whereabouts.ts`, edited on the world page
 *   and in the cockpit) give each party and character a place.
 * - "By place" is real protection, not a filter: the DM browser turns the
 *   characters present into an audience key (`placeAudience`) and stores the
 *   row for exactly them, like a wiki entry with an audience.
 * - There is no general board of its own (P8 follow-up): a DM who wants
 *   one creates it. Quests without a board, older ones included, are handed
 *   over directly (`questBoardOf`).
 */
import { isObject, UUID } from '../validate';
import { isAudienceKey, MAX_AUDIENCE_TOKENS } from '../wiki/doc';
import { HIDDEN_LINK } from '../world/links';
import { placeOfCharacter, type Memberships, type WhereaboutsPayload } from '../world/whereabouts';

export const BOARD_VERSION = 1;

export const SHOW_RULES = ['place', 'always', 'hidden'] as const;
export type ShowRule = (typeof SHOW_RULES)[number];

export const BOARD_LIMITS = { name: 120 } as const;

/**
 * Where a quest shows: the id of a board the reader sees, null when it is
 * handed over directly (no board stored, older quests included), undefined
 * when it hangs on a board the reader can't see (it stays off the overview).
 */
export function questBoardOf(board: string | null | undefined, visibleBoards: ReadonlySet<string>): string | null | undefined {
  if (board === null || board === undefined) return null;
  return visibleBoards.has(board) ? board : undefined;
}

export interface QuestBoardPayload {
  v: 1;
  name: string;
  /** Place of the board (world node); null for a board without a place */
  worldId: string | null;
  /** Shop the board hangs in, while all its readers can open the shop (`namedShopOf`) */
  shopId?: string;
  show: ShowRule;
  /** Audience key of the characters at its place, when shown by place */
  audience?: string;
}

type Unknown = Record<string, unknown>;
const hasOnly = (record: Unknown, keys: readonly string[]) => Object.keys(record).every((key) => keys.includes(key));
const isShowRule = (value: unknown): value is ShowRule => (SHOW_RULES as readonly unknown[]).includes(value);

export function parseShowRule(value: unknown): ShowRule | null {
  return isShowRule(value) ? value : null;
}

export function parseQuestBoard(value: unknown): QuestBoardPayload | null {
  if (!isObject(value) || value.v !== BOARD_VERSION || !hasOnly(value, ['v', 'name', 'worldId', 'shopId', 'show', 'audience'])) return null;
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > BOARD_LIMITS.name) return null;
  if (value.worldId !== null && (typeof value.worldId !== 'string' || !UUID.test(value.worldId))) return null;
  if (value.shopId !== undefined && (typeof value.shopId !== 'string' || !UUID.test(value.shopId))) return null;
  if (!isShowRule(value.show)) return null;
  if (value.audience !== undefined && !isAudienceKey(value.audience)) return null;
  return {
    v: BOARD_VERSION,
    name,
    worldId: value.worldId === null ? null : (value.worldId as string).toLowerCase(),
    ...(value.shopId !== undefined ? { shopId: (value.shopId as string).toLowerCase() } : {}),
    show: value.show,
    ...(value.audience !== undefined ? { audience: value.audience as string } : {}),
  };
}

/**
 * The audience key of the characters at a place or at a place inside it
 * (`inside`: the node ids below it); 'gm' when nobody is there. Characters
 * are listed one by one, so a member who split off from a party present
 * isn't let in. Capped at the audience limit (a campaign has far fewer
 * characters).
 */
export function placeAudience(worldId: string, inside: ReadonlySet<string>, characterIds: readonly string[], whereabouts: WhereaboutsPayload, memberships: Memberships): string {
  const present = characterIds.filter((id) => {
    const place = placeOfCharacter(id, whereabouts, memberships);
    return place !== null && (place === worldId || inside.has(place));
  });
  const tokens = [...new Set(present.map((id) => `c:${id.toLowerCase()}`))].sort().slice(0, MAX_AUDIENCE_TOKENS);
  return tokens.length > 0 ? tokens.join(' ') : 'gm';
}

/**
 * How a board or shop is stored for its show rule: everyone, DM roles, or
 * the audience of the characters at its place. A place rule without a place
 * shows it to nobody: the place may have been lost, not left out on purpose.
 */
export function showStorage(show: ShowRule, worldId: string | null, placeKey: (worldId: string) => string): { visibility: 'party' } | { visibility: 'gm' } | { visibility: 'selected'; audience: string } {
  if (show === 'always') return { visibility: 'party' };
  if (show === 'hidden' || worldId === null) return { visibility: 'gm' };
  return { visibility: 'selected', audience: placeKey(worldId) };
}

/** What of a shop matters to the boards in it; players have no `secret` */
export interface BoardShop {
  id: string;
  visibility: string;
  payload: { worldId: string | null; show?: ShowRule };
  secret: { payload: { boards?: string[] } } | null;
}

/** DM roles: the shop a board hangs in */
export const shopOfBoard = <S extends BoardShop>(boardId: string, shops: readonly S[]): S | undefined => shops.find((shop) => shop.secret?.payload.boards?.includes(boardId));

/**
 * The shop a board may name: only when everyone who reads the board can open
 * the shop. That is a shop for all members, or both shown by place, where the
 * same characters are.
 */
export function namedShopOf(show: ShowRule, shop: BoardShop | undefined): string | undefined {
  if (!shop || show === 'hidden') return undefined;
  return shop.visibility === 'party' || (shop.payload.show === 'place' && show === 'place') ? shop.id : undefined;
}

/**
 * Why a stored board's place can't be changed: 'off' while it hangs in a shop
 * and shops are switched off, 'unknown' while the shops are not loaded.
 */
export function boardPlaceLock(stored: boolean, shopsKnown: boolean, shopsOff: boolean, inShop: boolean): 'off' | 'unknown' | null {
  if (!stored) return null;
  if (!shopsKnown) return 'unknown';
  return shopsOff && inShop ? 'off' : null;
}

type PlacedBoard = { id: string; payload: Pick<QuestBoardPayload, 'worldId'> };

/** The place a board belongs to now: that of its shop, else its own. A shop without a place leaves the board without one. */
export function boardPlaceOf(board: PlacedBoard, shops: readonly BoardShop[]): string | null {
  const shop = shopOfBoard(board.id, shops);
  return shop ? shop.payload.worldId : board.payload.worldId;
}

/**
 * Whether a board shown by place has lost its place and is therefore hidden.
 * Boards from before the form asked for a place may have none and still show
 * to everyone; they stay as they are until someone edits them.
 */
export function hiddenWithoutPlace(board: { id: string; visibility: string; payload: Pick<QuestBoardPayload, 'worldId' | 'show'> }, shops: readonly BoardShop[]): boolean {
  if (board.payload.show !== 'place' || boardPlaceOf(board, shops) !== null) return false;
  return board.visibility !== 'party' || board.payload.worldId !== null;
}

/**
 * `placeKey` for something stored by place: where this page can't read which
 * hidden place it is, who is there is unknown, so its readers stay as they are.
 */
export const keptPlaceKey = (placeKey: (worldId: string) => string, stored: { show?: ShowRule; audience?: string } | undefined) => (worldId: string): string =>
  worldId === HIDDEN_LINK ? ((stored?.show === 'place' ? stored.audience : undefined) ?? 'gm') : placeKey(worldId);

/** The audience a quest offered on the board takes over (`QuestPayload.place`) */
export function boardQuestPlace(board: { id: string; visibility: string; payload: Pick<QuestBoardPayload, 'worldId' | 'show' | 'audience'> }, shops: readonly BoardShop[], placeKey: (worldId: string) => string): string | undefined {
  if (board.payload.show !== 'place') return undefined;
  const worldId = boardPlaceOf(board, shops);
  if (worldId !== null) return keptPlaceKey(placeKey, board.payload)(worldId);
  return hiddenWithoutPlace(board, shops) ? 'gm' : undefined;
}

/** Whether a reader at `place` is at the board's place or inside it (`ancestors`: the place and the nodes above it) */
export const isHere = (worldId: string | null, ancestors: readonly string[]): boolean => worldId !== null && ancestors.includes(worldId);
