/**
 * The page's side of cutting (plan 09, phase 2): a worker of its own per
 * picture, and the page itself where no worker starts or one breaks, e.g.
 * for lack of memory.
 */
import { onForgetShared } from '../api/shared';
import { WorkerUnavailableError, workerCalls } from '../crypto/workerCalls';
import { isInt, objectWith } from '../validate';
import { openCutter, type CutFile, type Cutter } from './cut';
import { MAP_EDGE_MAX, type MapSize } from './tiles';

/** Workers hold the map's key: they end when the vault is locked */
const open = new Set<() => void>();
onForgetShared(() => {
  for (const close of [...open]) close();
});

function sizeOf(value: unknown): MapSize | null {
  const raw = objectWith(value, ['width', 'height']);
  return raw && isInt(raw.width, 1, MAP_EDGE_MAX) && isInt(raw.height, 1, MAP_EDGE_MAX) ? { width: raw.width, height: raw.height } : null;
}

function fileOf(value: unknown): CutFile | null {
  const raw = objectWith(value, ['bytes', 'lengths']);
  if (!raw || !(raw.bytes instanceof Uint8Array) || !Array.isArray(raw.lengths)) return null;
  const { bytes } = raw;
  const lengths = raw.lengths.filter((length): length is number => isInt(length, 1, bytes.length));
  return lengths.length === raw.lengths.length && lengths.reduce((sum, length) => sum + length, 0) === bytes.length ? { bytes, lengths } : null;
}

export const openCutterBeside = (picture: Blob, mapKey: Uint8Array): Promise<Cutter | null> =>
  cutterBeside(
    () => new Worker(new URL('./cut.worker.ts', import.meta.url), { type: 'module' }),
    { open: picture, key: mapKey },
    () => openCutter(picture, mapKey),
  );

/** `start` as for `workerCalls`; `request` opens the worker's cutter, `open` one on the page */
export async function cutterBeside(start: () => Worker, request: unknown, openHere: () => Promise<Cutter | null>): Promise<Cutter | null> {
  const beside = workerCalls(start);
  let here: Promise<Cutter | null> | null = null;
  let closed = false;
  const onPage = () => (here ??= openHere());
  /** What the worker answers, or undefined when the page has to do it */
  const ask = async (body: unknown): Promise<unknown> => {
    if (here || !beside.usable()) return undefined;
    try {
      return await beside.call(body);
    } catch (err) {
      if (!(err instanceof WorkerUnavailableError) || closed) throw err;
      return undefined;
    }
  };
  const close = () => {
    closed = true;
    open.delete(close);
    beside.stop();
    here?.then((cutter) => cutter?.close()).catch(() => undefined);
  };
  open.add(close);
  const answer = await ask(request);
  const size = answer === undefined ? ((await onPage())?.size ?? null) : sizeOf(answer);
  if (!size || closed) {
    close();
    return null;
  }
  return {
    size,
    close,
    file: async (index) => {
      const cut = fileOf(await ask({ file: index }));
      if (cut) return cut;
      if (closed) throw new Error('map picture closed');
      const cutter = await onPage();
      if (!cutter) throw new Error('map picture unreadable');
      return cutter.file(index);
    },
  };
}
