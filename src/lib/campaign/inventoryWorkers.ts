/**
 * The workers that open inventory entries beside the page (package S5 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-4). They end when
 * the keys go.
 */
import { onForgetShared } from '../api/shared';
import type { HybridPrivateKeys } from '../crypto/types';
import { workerCalls, WorkerUnavailableError, type WorkerCalls } from '../crypto/workerCalls';
import type { OpenBatch } from './inventoryBatch';
import { openTask, parseOpenResults, type OpenResult, type OpenTask } from './inventoryOpen';

/** Fewer entries than this open faster on the page than in a worker that has to start */
const WORKER_MIN = 3;
/** Entries a worker opens before it takes the next ones; every answer is a short task for the page */
const BATCH = 20;
/** Phones have eight cores, of which few are fast; more workers only take memory */
const WORKERS_MAX = 3;

const pool: WorkerCalls[] = [];
onForgetShared(() => {
  // Workers hold the reader's private keys while they work
  for (const calls of pool) calls.stop();
});

function workersFor(batches: number): WorkerCalls[] {
  const most = Math.min(WORKERS_MAX, batches, Math.max(1, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));
  while (pool.length < most) pool.push(workerCalls(() => new Worker(new URL('./inventory.worker.ts', import.meta.url), { type: 'module' })));
  return pool.slice(0, most).filter((calls) => calls.usable());
}

/** Opens the entries in their order: beside the page when there are many, otherwise here */
export async function openTasks(tasks: readonly OpenTask[], privateKeys: HybridPrivateKeys): Promise<OpenResult[]> {
  const results: OpenResult[] = new Array(tasks.length);
  // The signing keys stay on the page
  const opening = { x25519PrivateKey: privateKeys.x25519PrivateKey, mlkemSecretKey: privateKeys.mlkemSecretKey };
  const open: number[] = [];
  for (let from = 0; from < tasks.length; from += BATCH) open.push(from);
  const here = async (from: number) => {
    for (let index = from; index < Math.min(from + BATCH, tasks.length); index++) results[index] = await openTask(tasks[index], privateKeys);
  };
  const workers = tasks.length < WORKER_MIN ? [] : workersFor(open.length);
  await Promise.all(
    workers.map(async (calls) => {
      for (let from = open.shift(); from !== undefined; from = open.shift()) {
        const batch: OpenBatch = { tasks: tasks.slice(from, from + BATCH), privateKeys: opening };
        const answer = await calls.call(batch).catch((err: unknown) => {
          if (err instanceof WorkerUnavailableError) return null;
          throw err;
        });
        const opened = parseOpenResults(answer, batch.tasks.length);
        if (!opened) {
          // Left for another worker or for the page
          open.unshift(from);
          return;
        }
        opened.forEach((result, index) => (results[from + index] = result));
      }
    }),
  );
  for (const from of open) await here(from);
  return results;
}
