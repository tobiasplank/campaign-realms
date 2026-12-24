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
import { SHOP_LIMITS } from '../shops/shop';
import { boardPlaceOf, boardQuestPlace, namedShopOf, shopOfBoard, showStorage, type QuestBoardPayload } from './board';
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

export interface BoardTarget {
  /** Of the stored board, or chosen for the new one before the first try */
  id: string;
  previous: OpenBoard | null;
  /** A try before this one failed and may have stored the board already */
  again: boolean;
}

/** The board as it is stored now */
async function boardNow(campaignId: string, { id, previous }: BoardTarget, keys: CampaignKeys, identity: Identity): Promise<OpenBoard | null> {
  const { boards, unreadable } = await loadPlaces(campaignId, keys, identity);
  const stored = boards.find((board) => board.id === id) ?? null;
  if (!stored && (previous || unreadable.includes(id))) throw new Error('board-not-readable');
  return stored;
}

/**
 * DM roles: stores a board and the shop it hangs in (undefined: none). It is
 * taken out of its old shop first, else `reconcilePlaces` could run in between
 * and set the new place back to that shop's. While `knownShops` is null they are
 * unknown, and the board stays where it hangs. A new try goes on with what
 * the last one stored. Returns the board's id.
 */
export async function saveBoardInShop(
  campaignId: string,
  board: Omit<QuestBoardPayload, 'audience' | 'shopId'>,
  shop: OpenShop | undefined,
  knownShops: readonly OpenShop[] | null,
  target: BoardTarget,
  placeKey: (worldId: string) => string,
  recipients: WikiRecipients,
  keys: CampaignKeys,
  identity: Identity,
): Promise<string> {
  const previous = target.again ? await boardNow(campaignId, target, keys, identity) : target.previous;
  const shops = knownShops && target.again ? await loadShops(campaignId, keys, identity) : knownShops;
  const old = previous && shops ? shopOfBoard(previous.id, shops) : undefined;
  if (previous && shops && old && old.id !== shop?.id) await setBoardShop(campaignId, previous.id, null, shops, keys, identity);
  const id = await saveBoard(campaignId, board, shop, previous, placeKey, recipients, keys, identity, target.id);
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
    const payload = { ...shop.payload, audience: wanted };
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
