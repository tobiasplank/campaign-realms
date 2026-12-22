/**
 * Browser side of outdated pages (plan
 * 20261221_plan_next_stage/01_versioning.md, section 6): remembers that this
 * page may not write any more and tells the bar (OutdatedBar.astro) once.
 */

/** Window event fired once when the page turns out to be too old, or newer than the server */
export const OUTDATED_EVENT = 'realm:client-outdated';

let outdated = false;

export const isPageOutdated = (): boolean => outdated;

export function announceOutdated(): void {
  if (outdated || typeof window === 'undefined') return;
  outdated = true;
  window.dispatchEvent(new CustomEvent(OUTDATED_EVENT));
}
