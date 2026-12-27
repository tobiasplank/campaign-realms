/**
 * Uploading a map picture (plan 09, phase 2): checked by its first bytes, cut
 * and locked beside the page, sent file by file. What fails for a moment is
 * sent again; an upload that ends early takes its files back, and what stays
 * behind when the page is closed is deleted by the nightly check of the
 * database: every file names the map it is meant for. Files count against the
 * campaign's own map storage.
 */
import { fetchWire } from '../api/client';
import { looseObject, str } from '../api/wire';
import { MAP_BUCKET } from '../assets';
import { generateRawAesKey } from '../crypto/aes';
import { bytesToBase64 } from '../crypto/encoding';
import type { CutFile, Cutter } from './cut';
import { openCutterBeside } from './cutBeside';
import { deleteMapFiles } from './client';
import { MAP_LIMITS, type MapFile, type MapPicture } from './map';
import { HEAD_BYTES, readPictureHead, type PictureHead } from './pictureHead';
import { packPlan, type MapSize } from './tiles';

export const MAP_SOURCE_LIMITS = {
  bytes: 150 * 1024 * 1024,
  /** Unpacked, a pixel takes four bytes: about 540 MB at this limit */
  pixels: 16_384 * 8_192,
} as const;

export type MapUploadProblem = 'type' | 'too-large' | 'unreadable' | 'full' | 'refused' | 'failed' | 'stopped';

/** `message` is the server's text when it sent one, otherwise empty */
export class MapUploadError extends Error {
  readonly problem: MapUploadProblem;

  constructor(problem: MapUploadProblem, message = '') {
    super(message);
    this.name = 'MapUploadError';
    this.problem = problem;
  }
}

/** Checks a chosen file before anything starts */
export async function checkMapFile(file: Blob): Promise<PictureHead> {
  if (file.size > MAP_SOURCE_LIMITS.bytes) throw new MapUploadError('too-large');
  const head = readPictureHead(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  if (!head) throw new MapUploadError('type');
  if (head.width * head.height > MAP_SOURCE_LIMITS.pixels) throw new MapUploadError('too-large');
  return head;
}

/** An answer of the server that is no success */
export class SendError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The map a file is meant for; its id is chosen before the first file */
export interface UploadTarget {
  campaignId: string;
  mapId: string;
}

async function sendFile({ campaignId, mapId }: UploadTarget, bytes: Uint8Array, signal: AbortSignal | undefined): Promise<string> {
  const form = new FormData();
  form.append('bucket', MAP_BUCKET);
  form.append('campaignId', campaignId);
  form.append('contentId', mapId);
  form.append('file', new File([bytes.slice().buffer], 'map.bin', { type: 'application/octet-stream' }));
  const { path } = await fetchWire('/api/assets/upload', { method: 'POST', body: form, signal }, looseObject({ path: str }), (status, message) => new SendError(status, message ?? ''));
  return path;
}

/** A picture, or what paints one straight into locked tiles (drawing/finish.ts) */
export type MapSource = Blob | ((key: Uint8Array) => Promise<Cutter | null>);

export interface MapUploadParts {
  cutter: (picture: Blob, key: Uint8Array) => Promise<Cutter | null>;
  send: (target: UploadTarget, bytes: Uint8Array, signal: AbortSignal | undefined) => Promise<string>;
  remove: (campaignId: string, paths: readonly string[]) => Promise<void>;
  wait: (ms: number) => Promise<void>;
}

export const UPLOAD_PARTS: MapUploadParts = {
  cutter: openCutterBeside,
  send: sendFile,
  remove: deleteMapFiles,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** Files on their way at the same time */
const AT_ONCE = 3;
const RETRY_AFTER_MS = [1000, 3000, 9000];

/** The status of an answer that won't change when asked again; null for a broken line or a busy server */
const finalStatus = (err: unknown): number | null => (err instanceof SendError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429 ? err.status : null);

export const uploadError = (err: unknown): MapUploadError => {
  if (err instanceof MapUploadError) return err;
  const status = finalStatus(err);
  const message = err instanceof SendError ? err.message : '';
  if (status === 413) return new MapUploadError('full', message);
  return new MapUploadError(status === null ? 'failed' : 'refused', message);
};

export interface MapUploadOptions {
  signal?: AbortSignal;
  /** Called with the size once it is known and after every stored file */
  onProgress?: (state: { stored: number; files: number; bytes: number; size: MapSize }) => void;
}

/** Sends one file, again when the line broke or the server is busy */
export async function sendPatiently(target: UploadTarget, bytes: Uint8Array, { signal, stopped }: { signal?: AbortSignal; stopped: () => boolean }, parts: Pick<MapUploadParts, 'send' | 'wait'> = UPLOAD_PARTS): Promise<string> {
  for (let tries = 0; ; tries += 1) {
    try {
      return await parts.send(target, bytes, signal);
    } catch (err) {
      if (stopped() || finalStatus(err) !== null || tries >= RETRY_AFTER_MS.length) throw err;
      await parts.wait(RETRY_AFTER_MS[tries]);
      if (stopped()) throw err;
    }
  }
}

/** Cuts, locks and stores a picture; the result goes into the map's payload */
export async function uploadMapPicture(target: UploadTarget, picture: MapSource, { signal, onProgress }: MapUploadOptions = {}, parts: MapUploadParts = UPLOAD_PARTS): Promise<MapPicture> {
  if (picture instanceof Blob) await checkMapFile(picture);
  const key = generateRawAesKey();
  const cutter = await (picture instanceof Blob ? parts.cutter(picture, key) : picture(key));
  if (!cutter) throw new MapUploadError('unreadable');
  const { size } = cutter;
  const count = packPlan(size).length;
  const files: (MapFile | null)[] = Array.from({ length: count }, () => null);
  let next = 0;
  let bytes = 0;
  let failure: MapUploadError | null = null;

  const stopped = () => {
    if (signal?.aborted) failure ??= new MapUploadError('stopped');
    return failure !== null;
  };
  // The cutter works on one file at a time, so the others wait for their turn
  let cutting: Promise<unknown> = Promise.resolve();
  const cutNext = (index: number): Promise<CutFile> => {
    const cut = cutting.then(() => cutter.file(index));
    cutting = cut.catch(() => undefined);
    return cut;
  };
  const line = async () => {
    while (!stopped() && next < count) {
      const index = next;
      next += 1;
      try {
        const cut = await cutNext(index);
        if (cut.lengths.some((length) => length > MAP_LIMITS.tileBytes)) throw new MapUploadError('too-large');
        if (stopped()) return;
        files[index] = { path: await sendPatiently(target, cut.bytes, { signal, stopped }, parts), lengths: cut.lengths };
        bytes += cut.bytes.length;
        onProgress?.({ stored: files.filter((file) => file !== null).length, files: count, bytes, size });
      } catch (err) {
        failure ??= signal?.aborted ? new MapUploadError('stopped') : uploadError(err);
      }
    }
  };

  onProgress?.({ stored: 0, files: count, bytes: 0, size });
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, line));
  } finally {
    cutter.close();
  }
  const stored = files.filter((file) => file !== null);
  if (stopped() || stored.length < count) {
    // What can't be taken back now stays for the nightly check
    if (stored.length > 0) await parts.remove(target.campaignId, stored.map((file) => file.path)).catch(() => undefined);
    throw failure ?? new MapUploadError('failed');
  }
  return { ...size, key: bytesToBase64(key), files: stored };
}
