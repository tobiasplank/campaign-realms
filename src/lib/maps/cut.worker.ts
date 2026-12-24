/**
 * Cuts and locks map pictures beside the page (plan 09, phase 2, [ARCH-8]).
 * One worker holds one picture: `open` answers its size (null when it can't
 * be read), `file` answers one of its files.
 */
import { answerCalls } from '../crypto/workerCalls';
import { isInt, objectWith } from '../validate';
import { openCutter, type Cutter } from './cut';

let cutter: Cutter | null = null;

answerCalls(async (body) => {
  const input = objectWith(body, ['open', 'key', 'file']);
  if (input?.open instanceof Blob && input.key instanceof Uint8Array) {
    cutter?.close();
    cutter = await openCutter(input.open, input.key);
    return cutter?.size ?? null;
  }
  if (cutter && isInt(input?.file, 0, 10_000)) return cutter.file(input.file);
  throw new Error('unknown map call');
});
