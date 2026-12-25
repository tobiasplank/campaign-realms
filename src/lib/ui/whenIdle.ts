/** Work that waits until the page's own is done (fix plan documentation/20261223_audit_2a_fixplan.md, S8) */

/** Longest wait for a quiet moment */
const IDLE_MS = 4000;

/** Runs once the page has nothing else to do; returns how to cancel it */
export function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback !== 'function') {
    const timer = window.setTimeout(run, IDLE_MS / 2);
    return () => window.clearTimeout(timer);
  }
  const handle = window.requestIdleCallback(run, { timeout: IDLE_MS });
  return () => window.cancelIdleCallback(handle);
}
