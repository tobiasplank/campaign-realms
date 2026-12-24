/**
 * Loading and saving quest boards (with the whereabouts, which the world
 * module owns: `loadWhereabouts` in src/lib/world), and keeping rows shown
 * "by place" stored for exactly the characters there (plan
 * 20261219_plan_ui_feedback_round, F3).
 *
 * `reconcilePlaces` runs in DM browsers next to the audience runs
 * (`AudienceAutomat`) and right after a DM role moves a party or character.
 * For every board and shop shown by place, and every quest offered on such a
 * board, it works out the audience key of the characters at that place (or
 * at a place inside it) and stores the row again when the key changed. The
 * recipients then follow from the audience key as for wiki entries. A board
 * in a shop follows the shop when it moves.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { uuidV7 } from '../crypto/campaignContent';
import { deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { QUEST_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import { buildWorldGraph, loadWhereabouts, loadWorldNodes } from '../world';
import type { WhereaboutsPayload } from '../world/whereabouts';
import { loadShops, updateShop, type OpenShop } from '../shops';
import { SHOP_CONTENT } from '../shops/kinds';
import { storedShop } from '../shops/links';
import { SHOP_LIMITS } from '../shops/shop';
import { boardPlaceOf, boardQuestPlace, namedShopOf, shopOfBoard, showStorage, type QuestBoardPayload, type ShowRule } from './board';
import { placeKeys } from './placeKeys';
import { loadQuestBook, questShare, saveQuest, storedFragments } from './index';

export interface OpenBoard {
  id: string;
  visibility: CampaignContentVisibility;
  payload: QuestBoardPayload;
  handle: ContentHandle;
  record: ContentRecord;
}

export interface Places {
  boards: OpenBoard[];
  /** Boards this page received but can't read (stored by a newer version, or without a key) */
  unreadable: string[];
  whereabouts: WhereaboutsPayload;
}

/** Boards the reader can open, and the whereabouts */
export async function loadPlaces(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Places> {
  const [records, where] = await Promise.all([fetchCampaignContent(campaignId, ['quest_board']), loadWhereabouts(campaignId, keys, identity)]);
  const boards: OpenBoard[] = [];
  const unreadable: string[] = [];
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(QUEST_CONTENT, record, keys, identity).catch(() => null);
      if (opened?.ok && opened.value.kind === 'quest_board') boards.push({ id: record.id, visibility: record.visibility, payload: opened.value.payload, handle: opened.handle, record });
      else unreadable.push(record.id);
    }),
  );
  boards.sort((a, b) => a.payload.name.localeCompare(b.payload.name));
  return { boards, unreadable, whereabouts: where.whereabouts };
}

/** DM roles: stores a board for its show rule; `shop` is the one it hangs in. Returns its id. */
export async function saveBoard(
  campaignId: string,
  board: Omit<QuestBoardPayload, 'audience' | 'shopId'>,
  shop: OpenShop | undefined,
  previous: OpenBoard | null,
  placeKey: (worldId: string) => string,
  recipients: WikiRecipients,
  keys: CampaignKeys,
  identity: Identity,
  /** Of a new board */
  newId = uuidV7(),
): Promise<string> {
  const id = previous?.id ?? newId;
  const storage = showStorage(board.show, board.worldId, placeKey);
  const shopId = namedShopOf(board.show, shop);
  const payload: QuestBoardPayload = { ...board, ...(shopId ? { shopId } : {}), ...(storage.visibility === 'selected' ? { audience: storage.audience } : {}) };
  let visibility: CampaignContentVisibility = storage.visibility;
  let boardRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  let stale = previous !== null && previous.visibility !== visibility;
  if (storage.visibility === 'selected') {
    const target = audiencePlan(storage.audience, recipients, previous?.record ?? null);
    visibility = target.visibility;
    stale = target.stale;
    if (target.visibility === 'selected') boardRecipients = target.recipients;
  }
  // A new key when readers change, so those who left can't read later versions
  const rekey = previous !== null && stale;
  await saveWithRetry(() =>
    saveCampaignContent(
      QUEST_CONTENT,
      { campaignId, kind: 'quest_board', visibility, payload, ...(previous ? { previous: previous.handle, ...(rekey ? { rekey: true } : {}) } : { id }), ...(boardRecipients ? { recipients: boardRecipients } : {}) },
      keys,
      identity,
    ),
  );
  return id;
}

/** DM roles: hangs a board in a shop (null: in none). `shops` tells which shops change; each is read afresh before it is stored. */
export async function setBoardShop(campaignId: string, boardId: string, shopId: string | null, shops: readonly OpenShop[], keys: CampaignKeys, identity: Identity): Promise<void> {
  const holds = (boards: readonly string[] | undefined) => boards?.includes(boardId) ?? false;
  for (const shop of shops) {
    if (holds(shop.secret?.payload.boards) === (shop.id === shopId)) continue;
    await updateShop(
      campaignId,
      shop.id,
      (payload, { boards, ...secret }) => {
        const next = [...(boards ?? []).filter((id) => id !== boardId), ...(shop.id === shopId ? [boardId] : [])].slice(-SHOP_LIMITS.boards);
        return { shop: payload, secret: { ...secret, ...(next.length > 0 ? { boards: next } : {}) } };
      },
      keys,
      identity,
    );
  }
}

/** The board is stored, but the shop it was to hang in is not */
export class BoardNotHungError extends Error {}

/** Someone else changed the board since it was opened */
export class BoardChangedError extends Error {}

/** What one try wanted to store */
export interface BoardTry {
  name: string;
  worldId: string | null;
  show: ShowRule;
  /** Shop it was to hang in */
  shopId: string | null;
}

export interface BoardTarget {
  /** Of the stored board, or chosen for the new one before the first try */
  id: string;
  /** The board and its shop as the form opened them */
  previous: OpenBoard | null;
  previousShopId: string | null;
  /** Tries before this one, which failed and may have stored the board or changed its shop */
  tries: readonly BoardTry[];
}

/** Whether the stored board is still the opened one or what an earlier try made of it, so storing it takes nothing from anyone */
function isOurs(stored: OpenBoard, shops: readonly OpenShop[] | null, { previous, previousShopId, tries }: BoardTarget): boolean {
  const { name, show, worldId } = stored.payload;
  const states: Omit<BoardTry, 'shopId'>[] = [...tries];
  // The audience run may have given the board its shop's place meanwhile
  if (previous) states.push(previous.payload, { ...previous.payload, worldId: boardPlaceOf(previous, shops ?? []) });
  if (!states.some((state) => state.name === name && state.show === show && state.worldId === worldId)) return false;
  if (!shops) return true;
  const shopId = shopOfBoard(stored.id, shops)?.id ?? null;
  // A try that changes the shop takes the board out of the old one first
  return shopId === previousShopId || tries.some((entry) => entry.shopId === shopId || (shopId === null && entry.shopId !== previousShopId));
}

/**
 * DM roles: stores a board and the shop it hangs in (undefined: none). It is
 * taken out of its old shop first, else `reconcilePlaces` could run in between
 * and set the new place back to that shop's. While the shops are not known to
 * the form, the board stays where it hangs. Everything is read afresh: a new
 * try goes on with what the last one stored, and nothing is touched when
 * someone else changed the board (`BoardChangedError`). Returns the board's id.
 */
export async function saveBoardInShop(
  campaignId: string,
  board: Omit<QuestBoardPayload, 'audience' | 'shopId'>,
  shop: OpenShop | undefined,
  shopsKnown: boolean,
  target: BoardTarget,
  placeKey: (worldId: string) => string,
  recipients: WikiRecipients,
  keys: CampaignKeys,
  identity: Identity,
): Promise<string> {
  const [{ boards, unreadable }, shops] = await Promise.all([loadPlaces(campaignId, keys, identity), shopsKnown ? loadShops(campaignId, keys, identity) : null]);
  const stored = boards.find((entry) => entry.id === target.id) ?? null;
  if (!stored && (target.previous || unreadable.includes(target.id))) throw new Error('board-not-readable');
  if (stored && !isOurs(stored, shops, target)) throw new BoardChangedError('board-changed');
  const old = stored && shops ? shopOfBoard(stored.id, shops) : undefined;
  if (stored && shops && old && old.id !== shop?.id) await setBoardShop(campaignId, stored.id, null, shops, keys, identity);
  const id = await saveBoard(campaignId, board, shop, stored, placeKey, recipients, keys, identity, target.id);
  if (shops && shop && old?.id !== shop.id) {
    try {
      await setBoardShop(campaignId, id, shop.id, shops, keys, identity);
    } catch (err) {
      throw new BoardNotHungError('board-not-hung', { cause: err });
    }
  }
  return id;
}

export async function deleteBoard(campaignId: string, board: OpenBoard, shops: readonly OpenShop[], keys: CampaignKeys, identity: Identity): Promise<void> {
  await deleteCampaignContent(campaignId, board.id);
  if (shopOfBoard(board.id, shops)) await setBoardShop(campaignId, board.id, null, shops, keys, identity);
}

/** Whether the board names another shop than it may name now */
const shopNameChanged = (board: OpenBoard, shops: readonly OpenShop[]): boolean => board.payload.shopId !== namedShopOf(board.payload.show, shopOfBoard(board.id, shops));

/**
 * DM roles: stores boards, shops and offered quests shown by place again
 * where the characters at their place changed. Returns how many rows were
 * stored. Skips all work while nothing is shown by place.
 */
export async function reconcilePlaces(campaignId: string, keys: CampaignKeys, identity: Identity, lang = 'en'): Promise<number> {
  if (!(await fetchContentOutline(campaignId)).some((row) => row.kind === 'quest_board' || row.kind === 'shop')) return 0;
  const [places, shops] = await Promise.all([loadPlaces(campaignId, keys, identity), loadShops(campaignId, keys, identity)]);
  const placeBoards = places.boards.filter((board) => board.payload.show === 'place' && board.payload.worldId !== null);
  const movedBoards = places.boards.filter((board) => boardPlaceOf(board, shops) !== board.payload.worldId || shopNameChanged(board, shops));
  const placeShops = shops.filter((shop) => shop.payload.show === 'place' && shop.payload.worldId !== null);
  // Quests only hang on stored boards; without any, no quest can be stored by place
  const book = places.boards.length > 0 ? await loadQuestBook(campaignId, keys, identity) : null;
  if (!places.boards.some((board) => board.payload.show === 'place') && movedBoards.length === 0 && placeShops.length === 0 && !book?.quests.some((quest) => quest.payload.place !== undefined)) return 0;

  const [nodes, recipients] = await Promise.all([loadWorldNodes(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  const placeKey = placeKeys(buildWorldGraph(nodes, lang), places.whereabouts, recipients);
  let stored = 0;

  for (const board of new Set([...placeBoards, ...movedBoards])) {
    const worldId = boardPlaceOf(board, shops);
    if (board.payload.show === 'place' && worldId === board.payload.worldId && !shopNameChanged(board, shops)) {
      const wanted = placeKey(worldId as string);
      if (board.payload.audience === wanted && !audiencePlan(wanted, recipients, board.record).stale) continue;
    }
    const { audience: _old, shopId: _shop, ...rest } = board.payload;
    await saveBoard(campaignId, { ...rest, worldId }, shopOfBoard(board.id, shops), board, placeKey, recipients, keys, identity);
    stored++;
  }

  for (const shop of placeShops) {
    const wanted = placeKey(shop.payload.worldId as string);
    const target = audiencePlan(wanted, recipients, shop.record);
    if (shop.payload.audience === wanted && !target.stale) continue;
    const payload = { ...storedShop(shop), audience: wanted };
    await saveWithRetry(() =>
      saveCampaignContent(
        SHOP_CONTENT,
        { campaignId, kind: 'shop', visibility: target.visibility, payload, previous: shop.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
        keys,
        identity,
      ),
    );
    stored++;
  }

  // Quests offered on a board shown by place
  const boardKey = new Map(places.boards.map((board) => [board.id, boardQuestPlace(board, shops, placeKey)]));
  const unreadable = new Set(places.unreadable);
  for (const quest of book?.quests ?? []) {
    // What this page can't read may be shown by place: rather leave a quest hidden than show it to everyone
    if (quest.payload.board && unreadable.has(quest.payload.board)) continue;
    const wanted = quest.payload.board && quest.payload.status === 'offered' && questShare(quest) === 'party' ? boardKey.get(quest.payload.board) : undefined;
    if (quest.payload.place === wanted) continue;
    const payload = { ...quest.payload };
    if (wanted) payload.place = wanted;
    else delete payload.place;
    await saveQuest(
      {
        campaignId,
        id: quest.id,
        payload,
        visibility: questShare(quest),
        notes: quest.secret?.payload.notes ?? '',
        hiddenObjectives: quest.secret?.payload.objectives ?? [],
        previous: quest,
        fragments: storedFragments(quest),
        logStatus: false,
      },
      recipients,
      keys,
      identity,
    );
    stored++;
  }
  return stored;
}
