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
 *
 * A place kept for DM roles never stands in the board itself (boardPlace.ts);
 * `reconcileBoardPlaces` moves it when the place is hidden or opened up.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { uuidV7 } from '../crypto/campaignContent';
import { ContentRequestError, checkDeletable, deleteCampaignContent, fetchCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { QUEST_CONTENT } from './kinds';
import { saveWithRetry } from '../campaignContent/library';
import { isDue, leavesAlone, playersRead, saveByRun } from '../campaignContent/runs';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import { buildWorldGraph, contentVisibility, loadWhereabouts, loadWorldNodes } from '../world';
import { knownLink, type OnHiding, type Split, type VisibilityOf } from '../world/links';
import type { WhereaboutsPayload } from '../world/whereabouts';
import type { OpenShop } from '../shops';
import { SHOP_CONTENT } from '../shops/kinds';
import { storedShop } from '../shops/links';
import { SHOP_LIMITS } from '../shops/shop';
import { boardPlaceOf, boardQuestPlace, keptPlaceKey, namedShopOf, shopOfBoard, showStorage, type QuestBoardPayload, type ShowRule } from './board';
import { boardPlaceRowId, isBoardPlace, splitBoardPlace, type BoardPlacePayload } from './boardPlace';
import { placeKeys } from './placeKeys';
import { loadQuestBook, questRows, questShare, saveQuest, storedFragments } from './index';

/** Loaded when a board in a shop needs it: with everything about buying and booking it weighs more than the quests can carry */
const shopStore = () => import('../shops');
const openShops = async (campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenShop[]> => (await shopStore()).loadShops(campaignId, keys, identity);

export interface OpenBoard {
  id: string;
  visibility: CampaignContentVisibility;
  /** With the hidden place, for readers who have it (DM roles) */
  payload: QuestBoardPayload;
  /** The place as the board itself names it; `HIDDEN_LINK` for a hidden one */
  stored: string | null;
  /** DM roles: the row of the hidden place */
  placeRow: { payload: BoardPlacePayload; handle: ContentHandle } | null;
  handle: ContentHandle;
  record: ContentRecord;
}

/** Every row a run asks for before it stores the board */
export const boardRows = ({ handle, placeRow }: OpenBoard): (ContentHandle | undefined)[] => [handle, placeRow?.handle];

export interface Places {
  boards: OpenBoard[];
  /** Boards this page received but can't read (stored by a newer version, or without a key) */
  unreadable: string[];
  whereabouts: WhereaboutsPayload;
}

/** Boards and their hidden places; `closedIds`: rows for DM roles these keys don't open */
async function openBoards(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ boards: OpenBoard[]; unreadable: string[]; known: Set<string>; closedIds: Set<string> }> {
  const boards: OpenBoard[] = [];
  const unreadable: string[] = [];
  const closedIds = new Set<string>();
  const placeRows = new Map<string, NonNullable<OpenBoard['placeRow']>>();
  const records = await fetchCampaignContent(campaignId, ['quest_board', 'quest_secret']);
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(QUEST_CONTENT, record, keys, identity).catch(() => null);
      if (opened?.ok && opened.value.kind === 'quest_board') {
        const { payload } = opened.value;
        boards.push({ id: record.id, visibility: record.visibility, payload, stored: payload.worldId, placeRow: null, handle: opened.handle, record });
      } else if (opened?.ok && opened.value.kind === 'quest_secret') {
        const { payload } = opened.value;
        if (isBoardPlace(payload)) placeRows.set(payload.boardId, { payload, handle: opened.handle });
      } else if (record.kind === 'quest_board') unreadable.push(record.id);
      else if (!opened || (!opened.ok && opened.reason === 'no-key')) closedIds.add(record.id);
    }),
  );
  for (const board of boards) {
    board.placeRow = placeRows.get(board.id) ?? null;
    board.payload = { ...board.payload, worldId: knownLink(board.stored) ?? board.placeRow?.payload.worldId ?? board.stored };
  }
  boards.sort((a, b) => a.payload.name.localeCompare(b.payload.name));
  return { boards, unreadable, closedIds, known: new Set(records.map((record) => record.id)) };
}

/** Boards the reader can open, and the whereabouts */
export async function loadPlaces(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Places> {
  const [{ boards, unreadable }, where] = await Promise.all([openBoards(campaignId, keys, identity), loadWhereabouts(campaignId, keys, identity)]);
  return { boards, unreadable, whereabouts: where.whereabouts };
}

/** The server said no, so nothing was stored; after a lost answer nobody knows */
const refused = (err: unknown): boolean => err instanceof ContentRequestError && err.status >= 400 && err.status < 500;

interface StoreBoardInput {
  campaignId: string;
  id: string;
  /** The board as loaded; null for a new one */
  current: OpenBoard | null;
  payload: QuestBoardPayload;
  split: Split<{ worldId: string | null }>;
  /** How the board is stored; undefined leaves its readers alone, and the board itself when nothing in it changes */
  row?: { visibility: CampaignContentVisibility; rekey: boolean; recipients?: ReturnType<typeof audiencePlan>['recipients'] };
}

/**
 * Stores a board and the row of its hidden place in an order in which no
 * interruption loses the place or shows it: the row holds it before the board
 * stops naming it, and lets go of it only after the board names it again.
 */
async function storeBoard({ campaignId, id, current, payload, split, row }: StoreBoardInput, keys: CampaignKeys, identity: Identity): Promise<void> {
  const held = current?.placeRow?.payload.worldId ?? null;
  let handle = current?.placeRow?.handle;
  const saveRow = async (worldId: string | null) => {
    const dm = keys.keys.dm;
    if (!handle && !dm) throw new Error('keys-missing');
    const target = handle ? { previous: handle } : { id: await boardPlaceRowId(campaignId, id, (dm as NonNullable<typeof dm>).key) };
    handle = await saveWithRetry(() => saveCampaignContent(QUEST_CONTENT, { campaignId, kind: 'quest_secret', visibility: 'gm', payload: { v: 1, boardId: id, ...(worldId ? { worldId } : {}) }, ...target }, keys, identity));
  };
  // Also when the row holds it already: another browser that prepared the same and is refused then can't take it back
  const hiding = split.hidden.worldId !== null && (split.hidden.worldId !== held || knownLink(current?.stored) !== null);
  if (hiding) await saveRow(split.hidden.worldId);
  // The board is stored first also when it names the place already: another browser that is still hiding it is refused then
  const clearing = split.hidden.worldId === null && held !== null;
  if (row || !current || clearing || split.open.worldId !== current.stored) {
    try {
      await saveWithRetry(() =>
        saveCampaignContent(
          QUEST_CONTENT,
          {
            campaignId,
            kind: 'quest_board',
            visibility: row?.visibility ?? current?.visibility ?? 'gm',
            payload: { ...payload, worldId: split.open.worldId },
            ...(current ? { previous: current.handle, ...(row?.rekey ? { rekey: true } : {}) } : { id }),
            ...(row?.recipients ? { recipients: row.recipients } : {}),
          },
          keys,
          identity,
        ),
      );
    } catch (err) {
      // Somebody else changed the board: what it says now must not meet the place meant for ours
      if (hiding && refused(err)) await saveRow(held).catch((undoErr: unknown) => console.error('[quests] Taking a hidden place back failed:', undoErr instanceof ContentRequestError ? undoErr.status : 'unknown'));
      throw err;
    }
  }
  if (clearing) await saveRow(null);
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
  const storage = showStorage(board.show, board.worldId, keptPlaceKey(placeKey, previous?.payload));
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
  const visible = board.worldId === null ? null : await contentVisibility(campaignId);
  const split = splitBoardPlace(board.worldId, previous && { worldId: previous.stored }, (place) => visible?.get(place));
  await storeBoard({ campaignId, id, current: previous, payload, split, row: { visibility, rekey, ...(boardRecipients ? { recipients: boardRecipients } : {}) } }, keys, identity);
  return id;
}

/** DM roles: hangs a board in a shop (null: in none). `shops` tells which shops change; each is read afresh before it is stored. */
export async function setBoardShop(campaignId: string, boardId: string, shopId: string | null, shops: readonly OpenShop[], keys: CampaignKeys, identity: Identity): Promise<void> {
  const holds = (boards: readonly string[] | undefined) => boards?.includes(boardId) ?? false;
  for (const shop of shops) {
    if (holds(shop.secret?.payload.boards) === (shop.id === shopId)) continue;
    await (await shopStore()).updateShop(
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
  const [{ boards, unreadable }, shops] = await Promise.all([loadPlaces(campaignId, keys, identity), shopsKnown ? openShops(campaignId, keys, identity) : null]);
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
  await checkDeletable(campaignId, [board.id, ...(board.placeRow ? [board.placeRow.handle.id] : [])]);
  await deleteCampaignContent(campaignId, board.id);
  if (board.placeRow) await deleteCampaignContent(campaignId, board.placeRow.handle.id);
  if (shopOfBoard(board.id, shops)) await setBoardShop(campaignId, board.id, null, shops, keys, identity);
}

/** Another DM browser may have stored the board meanwhile; the next try reads it anew */
const PLACE_TRIES = 3;

/**
 * DM roles: moves the place of a board that became hidden out of it, and back
 * once it is opened up; also brings boards in line that were stored before.
 * Touches no other board. Returns the names of boards that still name
 * something hidden because it could not be stored.
 */
export async function reconcileBoardPlaces(campaignId: string, keys: CampaignKeys, identity: Identity, onHiding?: OnHiding): Promise<{ stored: number; failed: string[] }> {
  const run = { stored: 0, failed: [] as string[] };
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'quest_board')) return run;
  const misplaced = (boards: readonly OpenBoard[], visibilityOf: VisibilityOf) =>
    boards.flatMap((board) => {
      const split = splitBoardPlace(board.payload.worldId, { worldId: board.stored }, visibilityOf);
      const inPlace = !board.handle.withheld && split.open.worldId === board.stored && split.hidden.worldId === (board.placeRow?.payload.worldId ?? null);
      const exposes = split.hidden.worldId !== null && knownLink(board.stored) !== null;
      return !inPlace && isDue(boardRows(board), board.handle, exposes) ? [{ board, split }] : [];
    });
  const known = new Map(outline.map((row) => [row.id, row.visibility]));
  for (let left = PLACE_TRIES; left > 0; left--) {
    const { boards, closedIds, known: loaded } = await openBoards(campaignId, keys, identity);
    if (left === PLACE_TRIES && misplaced(boards, (id) => known.get(id)).length === 0) return run;
    // The shared outline may be a minute old; before anything is written, ask again
    const rows = await requestContentOutline(campaignId);
    const fresh = new Map(rows.map((row) => [row.id, row.visibility]));
    // The place of this board may stand in a row this page can't read: it must not get a second one beside it
    const closed = rows.some((row) => row.kind === 'quest_secret' && (closedIds.has(row.id) || !loaded.has(row.id)));
    run.failed = [];
    const wrong = misplaced(boards, (id) => fresh.get(id));
    onHiding?.(wrong.flatMap(({ board, split }) => (playersRead(board.handle) && split.hidden.worldId && knownLink(board.stored) ? [board.payload.name] : [])));
    for (const { board, split } of wrong) {
      try {
        if (await leavesAlone(boardRows(board), board.handle, 'hide')) continue;
        if (closed && !board.placeRow) throw new Error('row-not-readable');
        // One taken from the players comes back as it is
        const row = board.handle.withheld ? { visibility: board.visibility, rekey: true } : undefined;
        await storeBoard({ campaignId, id: board.id, current: board, payload: board.payload, split, ...(row ? { row } : {}) }, keys, identity);
        run.stored++;
      } catch (err) {
        // One board never keeps the others from being brought in line
        console.error('[quests] Bringing the place of a board in line failed:', err instanceof ContentRequestError ? err.status : 'unknown');
        run.failed.push(board.payload.name);
      }
    }
    if (run.failed.length === 0) break;
  }
  return run;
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
  const [places, shops] = await Promise.all([loadPlaces(campaignId, keys, identity), openShops(campaignId, keys, identity)]);
  // Where only `HIDDEN_LINK` is left (the row for DM roles can't be read), who is there is unknown: readers stay as they are
  const placeBoards = places.boards.filter((board) => board.payload.show === 'place' && knownLink(board.payload.worldId));
  const movedBoards = places.boards.filter((board) => boardPlaceOf(board, shops) !== board.payload.worldId || shopNameChanged(board, shops));
  const placeShops = shops.filter((shop) => shop.payload.show === 'place' && knownLink(shop.payload.worldId));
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
    // Who reads it by place; one shown to everyone stops naming a shop only some of them know
    const next = board.payload.show === 'place' && knownLink(worldId) ? audiencePlan(placeKey(worldId as string), recipients, board.record) : board.payload.shopId && shopNameChanged(board, shops) ? 'hide' : null;
    if (await leavesAlone(boardRows(board), board.handle, next)) continue;
    const { audience: _old, shopId: _shop, ...rest } = board.payload;
    await saveBoard(campaignId, { ...rest, worldId }, shopOfBoard(board.id, shops), board, placeKey, recipients, keys, identity);
    stored++;
  }

  for (const shop of placeShops) {
    const wanted = placeKey(shop.payload.worldId as string);
    const target = audiencePlan(wanted, recipients, shop.record);
    if (shop.payload.audience === wanted && !target.stale) continue;
    const payload = { ...storedShop(shop), audience: wanted };
    const done = await saveByRun(
      SHOP_CONTENT,
      { campaignId, kind: 'shop', visibility: target.visibility, payload, previous: shop.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
      keys,
      identity,
    );
    if (done) stored++;
  }

  // Quests offered on a board shown by place
  const boardKey = new Map(places.boards.map((board) => [board.id, boardQuestPlace(board, shops, placeKey)]));
  const unreadable = new Set(places.unreadable);
  for (const quest of book?.quests ?? []) {
    // What this page can't read may be shown by place: rather leave a quest hidden than show it to everyone
    if (quest.payload.board && unreadable.has(quest.payload.board)) continue;
    const wanted = quest.payload.board && quest.payload.status === 'offered' && questShare(quest) === 'party' ? boardKey.get(quest.payload.board) : undefined;
    if (quest.payload.place === wanted) continue;
    if (await leavesAlone(questRows(quest), quest.handle, wanted ? audiencePlan(wanted, recipients, quest.record) : null)) continue;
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
