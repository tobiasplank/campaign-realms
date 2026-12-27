/**
 * Fetching a part of the page that loads later (base/Later.tsx; plan
 * 20261221_plan_next_stage/04_audit_speed_and_structure.md, page sizes): the
 * file once for everybody who asks, with its styles. After a failure the next
 * one asks again; Chromium answers that from its memory until the page loads
 * again (codeFile.ts), so whoever shows the failure offers that.
 */
import { loadStyles } from './lateStyles';

export interface LatePart<T> {
  /** The part, once it has been fetched */
  ready: () => T | null;
  fetch: () => Promise<T>;
}

export function latePart<T>(load: () => Promise<{ default: T; styles?: string }>): LatePart<T> {
  let loaded: T | null = null;
  let request: Promise<T> | null = null;
  return {
    ready: () => loaded,
    fetch: () =>
      (request ??= load()
        .then(async (module) => {
          if (module.styles) await loadStyles(module.styles);
          return (loaded = module.default);
        })
        .catch((err: unknown) => {
          // The next one asks the browser again
          request = null;
          throw err;
        })),
  };
}
