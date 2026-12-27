/**
 * Loading and storing the table, the queue and the pictures of scenes (plan
 * 20261221_plan_next_stage/07b, step 1). Table and queue have one row per
 * campaign (unique index); a change is applied to the newest state again when
 * another DM was faster, so neither loses anything.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { PICTURE_CONTENT, STAGE_CONTENT } from './kinds';
import { fetchRunningSession } from '../campaign/sessionsClient';
import { pieceOf, type ScenePicturePayload } from './piece';
import { deletePictureFiles, uploadPicture } from './pictures';
import { EMPTY_QUEUE, EMPTY_STAGE, queued, reworded, show, unqueued, withoutPiece, type StagePayload, type StageQueuePayload } from './stage';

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

/** DM roles: the pictures, the newest first, and the queue */
export async function loadPictures(context: Opened): Promise<{ pictures: OpenPicture[]; queue: StageQueuePayload; locked: number }> {
  const { campaignId, keys, identity } = context;
  const [records, queue] = await Promise.all([fetchCampaignContent(campaignId, ['scene_picture']), openQueue(context)]);
  const rows = await Promise.all(
    records.map(async (record): Promise<OpenPicture | null> => {
      const opened = await openCampaignContent(PICTURE_CONTENT, record, keys, identity);
      return opened.ok && opened.value.kind === 'scene_picture' ? { id: record.id, payload: opened.value.payload, handle: opened.handle, updatedAt: record.updatedAt } : null;
    }),
  );
  const pictures = rows.filter((row): row is OpenPicture => row !== null);
  return { pictures, queue: queue.payload, locked: rows.length - pictures.length };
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

export const changeStage = (context: Opened, change: (stage: StagePayload) => StagePayload): Promise<StagePayload> =>
  changed(
    () => openStage(context),
    change,
    (payload, handle) => saveCampaignContent(STAGE_CONTENT, { campaignId: context.campaignId, kind: 'stage', visibility: 'party', payload, ...target(handle) }, context.keys, context.identity),
  );

export const changeQueue = (context: Opened, change: (queue: StageQueuePayload) => StageQueuePayload): Promise<StageQueuePayload> =>
  changed(
    () => openQueue(context),
    change,
    (payload, handle) => saveCampaignContent(PICTURE_CONTENT, { campaignId: context.campaignId, kind: 'stage_queue', visibility: 'gm', payload, ...target(handle) }, context.keys, context.identity),
  );

/** Puts a stored picture on the table for everyone */
export async function showPicture(context: Opened, id: string, payload: ScenePicturePayload): Promise<StagePayload> {
  const running = (await fetchRunningSession(context.campaignId))?.id ?? null;
  return changeStage(context, (stage) => {
    const now = new Date();
    return show(stage, pieceOf(id, payload, now), running, now);
  });
}

/** Puts a picture at the end of the queue; false when the queue is full */
export async function enqueuePicture(context: Opened, id: string): Promise<boolean> {
  return (await changeQueue(context, (queue) => queued(queue, id))).items.includes(id);
}

/** Stores a picture; returns it as stored. New words also reach the table. */
export async function savePicture({ campaignId, keys, identity }: Opened, payload: ScenePicturePayload, previous: OpenPicture | null): Promise<OpenPicture> {
  const id = previous?.id ?? uuidV7();
  const handle = await saveWithRetry(() => saveCampaignContent(PICTURE_CONTENT, { campaignId, kind: 'scene_picture', visibility: 'gm', payload, ...(previous ? { previous: previous.handle } : { id }) }, keys, identity));
  if (previous && previous.payload.line !== payload.line) await changeStage({ campaignId, keys, identity }, (stage) => reworded(stage, id, payload.line));
  return { id, payload, handle, updatedAt: new Date().toISOString() };
}

/** A chosen file and the picture it became */
export interface KeptPicture {
  file: Blob;
  picture: OpenPicture;
}

/**
 * Stores a chosen file. When showing it failed afterwards, `kept` is what the
 * first try stored: the same file is never stored twice, only its words may
 * have changed since.
 */
export async function keepPicture(context: Opened, file: Blob, words: Pick<ScenePicturePayload, 'line' | 'note'>, kept: KeptPicture | null): Promise<KeptPicture> {
  if (kept?.file === file) {
    const { image, preview, line, note } = kept.picture.payload;
    if (line === words.line && note === words.note) return kept;
    return { file, picture: await savePicture(context, { v: 1, image, preview, ...words }, kept.picture) };
  }
  const files = await uploadPicture(context.campaignId, file);
  try {
    return { file, picture: await savePicture(context, { v: 1, ...files, ...words }, null) };
  } catch (err) {
    await deletePictureFiles(files);
    throw err;
  }
}

/** Takes the picture off the table first, so nobody looks at a file that is gone; the files go last */
export async function deletePicture(context: Opened, picture: Pick<OpenPicture, 'id' | 'payload'>): Promise<void> {
  await changeStage(context, (stage) => withoutPiece(stage, picture.id));
  await changeQueue(context, (queue) => unqueued(queue, picture.id));
  await deleteCampaignContent(context.campaignId, picture.id);
  await deletePictureFiles(picture.payload);
}
