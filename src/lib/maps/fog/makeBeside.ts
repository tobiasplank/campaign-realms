/** The page's side of making pictures: a worker, or the page itself where none starts or one breaks */
import { onForgetShared } from '../../api/shared';
import { WorkerUnavailableError, workerCalls } from '../../crypto/workerCalls';
import { browserCodec } from './codec';
import { makeFiles, type MadeFile, type MakeInput } from './make';
import { parseMadeFiles } from './makeWire';

const beside = workerCalls(() => new Worker(new URL('./make.worker.ts', import.meta.url), { type: 'module' }));
// It is handed keys
onForgetShared(() => beside.stop());

export async function makeFilesBeside(input: MakeInput): Promise<MadeFile[]> {
  if (beside.usable()) {
    try {
      const files = parseMadeFiles(await beside.call(input));
      if (!files) throw new Error('fog pictures');
      return files;
    } catch (err) {
      if (!(err instanceof WorkerUnavailableError)) throw err;
    }
  }
  return makeFiles(input, browserCodec());
}
