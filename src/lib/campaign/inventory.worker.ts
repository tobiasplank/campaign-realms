/**
 * Opens inventory entries beside the page (package S5 of
 * documentation/20261223_audit_2a_fixplan.md, finding A2-P-4). Only our own
 * page talks to it; the page checks what comes back.
 */
import { answerCalls } from '../crypto/workerCalls';
import { openBatchWire } from './inventoryBatch';
import { openTask, type OpenResult } from './inventoryOpen';

answerCalls(async (body) => {
  const { tasks, privateKeys } = openBatchWire(body);
  const results: OpenResult[] = [];
  for (const task of tasks) results.push(await openTask(task, privateKeys));
  return results;
});
