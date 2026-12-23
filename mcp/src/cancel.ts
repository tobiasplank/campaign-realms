/**
 * Cancelled tool calls (plan 20261221_plan_next_stage/04, section 11,
 * FB-16): the client's `notifications/cancelled` stops a call before its
 * next write. The signal travels with the call through every domain
 * function, so the one gate in runtime.ts covers all tools; a request that
 * is on its way finishes, nothing after it is sent.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

const current = new AsyncLocalStorage<AbortSignal>();

export class CancelledError extends Error {
  constructor() {
    super('The user cancelled this call.');
    this.name = 'CancelledError';
  }
}

export const runCancellable = <T>(signal: AbortSignal, run: () => T): T => current.run(signal, run);

/** True once the call this code runs for was cancelled */
export const isCancelled = (): boolean => current.getStore()?.aborted === true;
