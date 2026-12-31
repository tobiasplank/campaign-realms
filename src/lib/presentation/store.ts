/**
 * Loading and storing the table, the queue and the pictures of scenes (plan
 * 20261221_plan_next_stage/07b, step 1). Table and queue have one row per
 * campaign (unique index); a change is applied to the newest state again when
 * another DM was faster, so neither loses anything.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, requestContentRow, saveCampaignContent, surelyNotStored, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { NO_ALBUMS, withoutPictures, type AlbumsPayload } from './albums';
import { PICTURE_CONTENT, STAGE_CONTENT } from './kinds';
import { fetchRunningSession } from '../campaign/sessionsClient';
import type { MapPiece } from './mapPiece';
import type { PaperPiece } from './paper';
import { pieceOf, type ScenePicturePayload } from './piece';
import { deleteWikiImage } from '../wiki/images';
import { deletePictureFiles, uploadPicture } from './pictures';
import { cleared, EMPTY_QUEUE, EMPTY_STAGE, onlyOnTable, queued, reworded, show, unqueued, withoutPiece, type StagePayload, type StageQueuePayload } from './stage';

export interface Opened {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
}

export interface OpenPicture {
  id: string;
  payload: ScenePicturePayload;
  handle: ContentHandle;
  updatedAt: string;
}

/** A row there is one of; without `handle` it doesn't exist yet */
interface Single<T> {
  payload: T;
  handle: ContentHandle | null;
}

/** The row is there, but this browser can't read it: writing would drop what others see */
export class StageUnreadableError extends Error {}

/** What lies on the table; null while the reader's key is missing */
export async function loadStage({ campaignId, keys, identity }: Opened): Promise<StagePayload | null> {
  try {
    return (await openStage({ campaignId, keys, identity })).payload;
  } catch (err) {
    if (err instanceof StageUnreadableError) return null;
    throw err;
  }
}

async function openStage({ campaignId, keys, identity }: Opened): Promise<Single<StagePayload>> {
  const [record] = await fetchCampaignContent(campaignId, ['stage']);
  if (!record) return { payload: EMPTY_STAGE, handle: null };
  const opened = await openCampaignContent(STAGE_CONTENT, record, keys, identity);
  if (!opened.ok) throw new StageUnreadableError(opened.reason);
  return { payload: opened.value.payload, handle: opened.handle };
}

async function openQueue({ campaignId, keys, identity }: Opened): Promise<Single<StageQueuePayload>> {
  const [record] = await fetchCampaignContent(campaignId, ['stage_queue']);
  if (!record) return { payload: EMPTY_QUEUE, handle: null };
  const opened = await openCampaignContent(PICTURE_CONTENT, record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'stage_queue') throw new StageUnreadableError(opened.ok ? 'damaged' : opened.reason);
  return { payload: opened.value.payload, handle: opened.handle };
}

async function openAlbums({ campaignId, keys, identity }: Opened): Promise<Single<AlbumsPayload>> {
  const [record] = await fetchCampaignContent(campaignId, ['picture_albums']);
  if (!record) return { payload: NO_ALBUMS, handle: null };
  const opened = await openCampaignContent(PICTURE_CONTENT, record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'picture_albums') throw new StageUnreadableError(opened.ok ? 'damaged' : opened.reason);
  return { payload: opened.value.payload, handle: opened.handle };
}

/** DM roles: which picture stands in which album; null when this browser can't read it, so the pictures still show */
export async function loadAlbums(context: Opened): Promise<AlbumsPayload | null> {
  try {
    return (await openAlbums(context)).payload;
  } catch (err) {
    if (err instanceof StageUnreadableError) return null;
    throw err;
  }
}

/** DM roles: the pictures, the newest first, the queue and the albums */
export async function loadPictures(context: Opened): Promise<{ pictures: OpenPicture[]; queue: StageQueuePayload; albums: AlbumsPayload | null; locked: number }> {
  const { campaignId, keys, identity } = context;
  const [records, queue, albums] = await Promise.all([fetchCampaignContent(campaignId, ['scene_picture']), openQueue(context), loadAlbums(context)]);
  const rows = await Promise.all(
    records.map(async (record): Promise<OpenPicture | null> => {
      const opened = await openCampaignContent(PICTURE_CONTENT, record, keys, identity);
      return opened.ok && opened.value.kind === 'scene_picture' ? { id: record.id, payload: opened.value.payload, handle: opened.handle, updatedAt: record.updatedAt } : null;
    }),
  );
  const pictures = rows.filter((row): row is OpenPicture => row !== null);
  return { pictures, queue: queue.payload, albums, locked: rows.length - pictures.length };
}

const TRIES = 3;

/** Applies `change` to the newest state and stores it; returns what is stored */
async function changed<T>(open: () => Promise<Single<T>>, change: (payload: T) => T, save: (payload: T, handle: ContentHandle | null) => Promise<unknown>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const { payload, handle } = await open();
    const next = change(payload);
    if (next === payload) return payload;
    try {
      await saveWithRetry(() => save(next, handle));
      return next;
    } catch (err) {
      if (!(err instanceof ContentRequestError) || err.status !== 409 || attempt >= TRIES) throw err;
    }
  }
}

const target = (handle: ContentHandle | null) => (handle ? { previous: handle } : { id: uuidV7() });

const mapFileOf = ({ shown }: StagePayload): string | null => (shown?.type === 'map' ? shown.image.path : null);

/** The picture of a map is drawn for the table alone: once it no longer lies there, its file goes */
export async function changeStage(context: Opened, change: (stage: StagePayload) => StagePayload): Promise<StagePayload> {
  let before: string | null = null;
  const stage = await changed(
    () => openStage(context),
    (stored) => {
      before = mapFileOf(stored);
      return change(stored);
    },
    (payload, handle) => saveCampaignContent(STAGE_CONTENT, { campaignId: context.campaignId, kind: 'stage', visibility: 'party', payload, ...target(handle) }, context.keys, context.identity),
  );
  if (before && before !== mapFileOf(stage)) await deleteWikiImage(before);
  return stage;
}

export const changeQueue = (context: Opened, change: (queue: StageQueuePayload) => StageQueuePayload): Promise<StageQueuePayload> =>
  changed(
    () => openQueue(context),
    change,
    (payload, handle) => saveCampaignContent(PICTURE_CONTENT, { campaignId: context.campaignId, kind: 'stage_queue', visibility: 'gm', payload, ...target(handle) }, context.keys, context.identity),
  );

export const changeAlbums = (context: Opened, change: (albums: AlbumsPayload) => AlbumsPayload): Promise<AlbumsPayload> =>
  changed(
    () => openAlbums(context),
    change,
    (payload, handle) => saveCampaignContent(PICTURE_CONTENT, { campaignId: context.campaignId, kind: 'picture_albums', visibility: 'gm', payload, ...target(handle) }, context.keys, context.identity),
  );

/** Puts a stored picture on the table for everyone; `once` may differ from how the picture is set */
export async function showPicture(context: Opened, id: string, payload: ScenePicturePayload, once = payload.once ?? false): Promise<StagePayload> {
  const running = (await fetchRunningSession(context.campaignId))?.id ?? null;
  return changeStage(context, (stage) => {
    const now = new Date();
    return show(stage, pieceOf(id, payload, now), running, now, once);
  });
}

/** Puts one page of a quest or document, or the picture of a map, on the table for everyone */
export async function showPiece(context: Opened, piece: PaperPiece | MapPiece): Promise<StagePayload> {
  const running = (await fetchRunningSession(context.campaignId))?.id ?? null;
  return changeStage(context, (stage) => show(stage, piece, running, new Date()));
}

/** Puts pictures, quests, documents and maps at the end of the queue in one step; how many of them stand there now */
export async function enqueueRows(context: Opened, ids: readonly string[], exists: (id: string) => boolean = () => true): Promise<number> {
  const { items } = await changeQueue(context, (queue) => ids.reduce(queued, cleared(queue, exists)));
  return ids.filter((id) => items.includes(id)).length;
}

/** Stores a picture; the words on the table follow in `keepPicture` */
async function savePicture({ campaignId, keys, identity }: Opened, id: string, payload: ScenePicturePayload, previous: OpenPicture | null): Promise<OpenPicture> {
  const handle = await saveWithRetry(() => saveCampaignContent(PICTURE_CONTENT, { campaignId, kind: 'scene_picture', visibility: 'gm', payload, ...(previous ? { previous: previous.handle } : { id }) }, keys, identity));
  return { id, payload, handle, updatedAt: new Date().toISOString() };
}

/** The picture as the server holds it now; null when it holds none */
async function storedPicture({ campaignId, keys, identity }: Opened, id: string): Promise<OpenPicture | null> {
  const record = await requestContentRow(campaignId, id);
  if (!record) return null;
  const opened = await openCampaignContent(PICTURE_CONTENT, record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'scene_picture') throw new StageUnreadableError(opened.ok ? 'damaged' : opened.reason);
  return { id, payload: opened.value.payload, handle: opened.handle, updatedAt: record.updatedAt };
}

/** What a DM says about a picture */
export type PictureWords = Pick<ScenePicturePayload, 'name' | 'line' | 'note' | 'once'>;

const sameWords = (a: PictureWords, b: PictureWords): boolean => a.name === b.name && a.line === b.line && a.note === b.note && a.once === b.once;

/** What a form knows about the picture it stores, kept from one try to the next */
export interface KeptPicture {
  /** The chosen file; null when only the words of a stored picture change */
  file: Blob | null;
  id: string;
  files: Pick<ScenePicturePayload, 'image' | 'preview'>;
  /** As stored; null while nothing is, or while nobody knows */
  picture: OpenPicture | null;
  /** The answer to a save got lost: the server is asked before anything else */
  unsure: boolean;
}

export const keptFrom = (picture: OpenPicture): KeptPicture => ({ file: null, id: picture.id, files: { image: picture.payload.image, preview: picture.payload.preview }, picture, unsure: false });

/**
 * Stores a chosen file or new words. `kept` lives as long as the form: a
 * second try goes on where the first one stopped, so the same file never
 * becomes two pictures. Files go only when their picture surely does not
 * exist; without an answer it may.
 */
export async function keepPicture(context: Opened, file: Blob | null, words: PictureWords, kept: { current: KeptPicture | null }): Promise<OpenPicture> {
  let mine = kept.current?.file === file ? kept.current : null;
  const again = mine !== null;
  if (!mine) {
    if (!file) throw new Error('nothing to store');
    mine = { file, id: uuidV7(), files: await uploadPicture(context.campaignId, file), picture: null, unsure: false };
    kept.current = mine;
  }
  if (mine.unsure) {
    mine.picture = await storedPicture(context, mine.id);
    mine.unsure = mine.picture === null;
    // Someone deleted the picture whose words change here; it does not come back without its files
    if (!file && !mine.picture) throw new Error('picture gone');
  }
  const { image, preview } = mine.files;
  const before = mine.picture;
  if (!before || !sameWords(before.payload, words)) {
    try {
      mine.picture = await savePicture(context, mine.id, { v: 1, image, preview, ...words }, before);
      mine.unsure = false;
    } catch (err) {
      const taken = err instanceof ContentRequestError && err.taken;
      if (!surelyNotStored(err) || taken) Object.assign(mine, { picture: null, unsure: true });
      else if (!before && !mine.unsure) {
        kept.current = null;
        await deletePictureFiles(mine.files);
      }
      throw err;
    }
  }
  const stored = mine.picture;
  if (!stored) throw new Error('nothing stored');
  // An earlier try or the form for words may have a picture that lies on the table already
  if (again) await changeStage(context, (stage) => {
      const next = reworded(stage, stored.id, words.line);
      return words.once ? onlyOnTable(next, stored.id) : next;
    });
  return stored;
}

/**
 * Before a quest, document or map is deleted: off the table and out of the
 * queue, so nobody looks at something that is gone. A table this browser
 * can't read keeps no one from deleting. `onTable`: its ids there, of a map
 * others than its own (mapStore.ts).
 */
export async function takeOff(context: Opened, id: string, onTable: readonly string[] = [id]): Promise<void> {
  for (const step of [() => changeStage(context, (stage) => onTable.reduce(withoutPiece, stage)), () => changeQueue(context, (queue) => unqueued(queue, id))]) {
    try {
      await step();
    } catch (err) {
      if (!(err instanceof StageUnreadableError)) throw err;
    }
  }
}

/**
 * Takes pictures off the table first, so nobody looks at a file that is gone,
 * then out of queue and albums; the files go last. Stops at the first that
 * can't be deleted; those before it are gone.
 */
export async function deletePictures(context: Opened, pictures: readonly Pick<OpenPicture, 'id' | 'payload'>[]): Promise<void> {
  const ids = pictures.map(({ id }) => id);
  await changeStage(context, (stage) => ids.reduce(withoutPiece, stage));
  await changeQueue(context, (queue) => ids.reduce(unqueued, queue));
  try {
    await changeAlbums(context, (albums) => withoutPictures(albums, ids));
  } catch (err) {
    // Albums this browser can't open keep the ids; who can open them skips ids without a picture
    if (!(err instanceof StageUnreadableError)) throw err;
  }
  for (const { id, payload } of pictures) {
    await saveWithRetry(() => deleteCampaignContent(context.campaignId, id));
    await deletePictureFiles(payload);
  }
}
