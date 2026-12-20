/**
 * Loading and saving quest boards and whereabouts, and keeping rows shown
 * "by place" stored for exactly the characters there (plan
 * 20261219_plan_ui_feedback_round, F3).
 *
 * `reconcilePlaces` runs in DM browsers next to the audience runs
 * (`AudienceAutomat`) and right after a DM role moves a party or character.
 * For every board and shop shown by place, and every quest offered on such a
 * board, it works out the audience key of the characters at that place (or
 * at a place inside it) and stores the row again when the key changed. The
 * recipients then follow from the audience key as for wiki entries.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { uuidV7 } from '../crypto/campaignContent';
import { deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { ContentRecord } from '../campaignContent/wire';
import type { CampaignContentVisibility } from '../../types/database.types';
import { audiencePlan, fetchWikiRecipients, type WikiRecipients } from '../wiki/store';
import { buildWorldGraph, descendantIds, loadWorldNodes, type WorldGraph } from '../world';
import { loadShops, type OpenShop } from '../shops';
import { EMPTY_WHEREABOUTS, placeAudience, showStorage, type QuestBoardPayload, type ShowRule, type WhereaboutsPayload } from './board';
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
  whereabouts: WhereaboutsPayload;
  whereaboutsHandle: ContentHandle | null;
}

/** Boards the reader can open, and the whereabouts */
export async function loadPlaces(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<Places> {
  const records = await fetchCampaignContent(campaignId, ['quest_board', 'whereabouts']);
  const boards: OpenBoard[] = [];
  let whereabouts: { payload: WhereaboutsPayload; handle: ContentHandle; at: string } | null = null;
  await Promise.all(
    records.map(async (record) => {
      const opened = await openCampaignContent(record, keys, identity).catch(() => null);
      if (!opened?.ok) return;
      const { value } = opened;
      if (value.kind === 'quest_board') boards.push({ id: record.id, visibility: record.visibility, payload: value.payload, handle: opened.handle, record });
      // One row per campaign; the newest wins
      else if (value.kind === 'whereabouts' && (!whereabouts || record.updatedAt > whereabouts.at)) whereabouts = { payload: value.payload, handle: opened.handle, at: record.updatedAt };
    }),
  );
  const chosen = whereabouts as { payload: WhereaboutsPayload; handle: ContentHandle } | null;
  boards.sort((a, b) => a.payload.name.localeCompare(b.payload.name));
  return { boards, whereabouts: chosen?.payload ?? EMPTY_WHEREABOUTS, whereaboutsHandle: chosen?.handle ?? null };
}

/** The audience key of a place, for the current whereabouts and parties */
export function placeKeys(graph: WorldGraph, whereabouts: WhereaboutsPayload, recipients: Pick<WikiRecipients, 'characters' | 'memberships'>): (worldId: string) => string {
  const characterIds = recipients.characters.map((character) => character.characterId);
  const cache = new Map<string, string>();
  return (worldId) => {
    let key = cache.get(worldId);
    if (key === undefined) {
      key = placeAudience(worldId, descendantIds(graph, worldId), characterIds, whereabouts, recipients.memberships);
      cache.set(worldId, key);
    }
    return key;
  };
}

/** DM roles: stores a board for its show rule. Returns its id. */
export async function saveBoard(
  campaignId: string,
  board: Omit<QuestBoardPayload, 'audience'>,
  previous: OpenBoard | null,
  placeKey: (worldId: string) => string,
  recipients: WikiRecipients,
  keys: CampaignKeys,
  identity: Identity,
): Promise<string> {
  const id = previous?.id ?? uuidV7();
  const storage = showStorage(board.show, board.worldId, placeKey);
  const payload: QuestBoardPayload = { ...board, ...(storage.visibility === 'selected' ? { audience: storage.audience } : {}) };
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
      { campaignId, kind: 'quest_board', visibility, payload, ...(previous ? { previous: previous.handle, ...(rekey ? { rekey: true } : {}) } : { id }), ...(boardRecipients ? { recipients: boardRecipients } : {}) },
      keys,
      identity,
    ),
  );
  return id;
}

export async function deleteBoard(campaignId: string, board: OpenBoard): Promise<void> {
  await deleteCampaignContent(campaignId, board.id);
}

/**
 * DM roles: changes the show rule of a shop and stores it for its readers:
 * everyone, DM roles only or the characters at its place.
 */
export async function saveShopShow(
  campaignId: string,
  shop: OpenShop,
  show: ShowRule,
  placeKey: (worldId: string) => string,
  recipients: WikiRecipients,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  const storage = showStorage(show, shop.payload.worldId, placeKey);
  const { audience: _old, ...rest } = shop.payload;
  const payload = { ...rest, show, ...(storage.visibility === 'selected' ? { audience: storage.audience } : {}) };
  let visibility: CampaignContentVisibility = storage.visibility;
  let shopRecipients: ReturnType<typeof audiencePlan>['recipients'] | undefined;
  if (storage.visibility === 'selected') {
    const target = audiencePlan(storage.audience, recipients, shop.record);
    visibility = target.visibility;
    if (target.visibility === 'selected') shopRecipients = target.recipients;
  }
  await saveWithRetry(() =>
    saveCampaignContent(
      { campaignId, kind: 'shop', visibility, payload, previous: shop.handle, rekey: true, ...(shopRecipients ? { recipients: shopRecipients } : {}) },
      keys,
      identity,
    ),
  );
}

/** DM roles: stores where parties and characters are */
export async function saveWhereabouts(campaignId: string, whereabouts: WhereaboutsPayload, previous: ContentHandle | null, keys: CampaignKeys, identity: Identity): Promise<void> {
  await saveWithRetry(() => saveCampaignContent({ campaignId, kind: 'whereabouts', visibility: 'party', payload: whereabouts, ...(previous ? { previous } : { id: uuidV7() }) }, keys, identity));
}

/**
 * DM roles: stores boards, shops and offered quests shown by place again
 * where the characters at their place changed. Returns how many rows were
 * stored. Skips all work while nothing is shown by place.
 */
export async function reconcilePlaces(campaignId: string, keys: CampaignKeys, identity: Identity, lang = 'en'): Promise<number> {
  const [places, shops] = await Promise.all([loadPlaces(campaignId, keys, identity), loadShops(campaignId, keys, identity)]);
  const placeBoards = places.boards.filter((board) => board.payload.show === 'place' && board.payload.worldId !== null);
  const placeShops = shops.filter((shop) => shop.payload.show === 'place' && shop.payload.worldId !== null);
  // Quests only hang on stored boards; without any, no quest can be stored by place
  const book = places.boards.length > 0 ? await loadQuestBook(campaignId, keys, identity) : null;
  if (placeBoards.length === 0 && placeShops.length === 0 && !book?.quests.some((quest) => quest.payload.place !== undefined)) return 0;

  const [nodes, recipients] = await Promise.all([loadWorldNodes(campaignId, keys, identity), fetchWikiRecipients(campaignId, identity)]);
  const placeKey = placeKeys(buildWorldGraph(nodes, lang), places.whereabouts, recipients);
  let stored = 0;

  for (const board of placeBoards) {
    const wanted = placeKey(board.payload.worldId as string);
    if (board.payload.audience === wanted && !audiencePlan(wanted, recipients, board.record).stale) continue;
    const { audience: _old, ...rest } = board.payload;
    await saveBoard(campaignId, rest, board, placeKey, recipients, keys, identity);
    stored++;
  }

  for (const shop of placeShops) {
    const wanted = placeKey(shop.payload.worldId as string);
    const target = audiencePlan(wanted, recipients, shop.record);
    if (shop.payload.audience === wanted && !target.stale) continue;
    const payload = { ...shop.payload, audience: wanted };
    await saveWithRetry(() =>
      saveCampaignContent(
        { campaignId, kind: 'shop', visibility: target.visibility, payload, previous: shop.handle, rekey: true, ...(target.visibility === 'selected' ? { recipients: target.recipients } : {}) },
        keys,
        identity,
      ),
    );
    stored++;
  }

  // Quests offered on a board shown by place
  const boardPlace = new Map(placeBoards.map((board) => [board.id, board.payload.worldId as string]));
  for (const quest of book?.quests ?? []) {
    const worldId = quest.payload.board ? boardPlace.get(quest.payload.board) : undefined;
    const wanted = worldId && quest.payload.status === 'offered' && questShare(quest) === 'party' ? placeKey(worldId) : undefined;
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
