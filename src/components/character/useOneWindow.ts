/**
 * Elects one window of the browser for work that must happen once although
 * several show the same thing (the wear of a hit, `useItemCare.ts`); when it
 * closes, the next one goes on. `usePlayState` elects the page that stores
 * the same way, but that may be the fight, which shows no sheet.
 */
import { useEffect, useRef } from 'react';

/**
 * True in the elected window; without a name or in browsers that can't elect
 * in every `able` one. A window that can't do the work leaves it to the others.
 */
export function useOneWindow(name: string | null, able: boolean): { readonly current: boolean } {
  const alone = name === null || typeof navigator === 'undefined' || !('locks' in navigator);
  const elected = useRef(able && alone);
  useEffect(() => {
    elected.current = able && alone;
    if (!able || alone) return;
    const abort = new AbortController();
    let release: (() => void) | null = null;
    navigator.locks
      .request(name, { signal: abort.signal }, () => {
        if (abort.signal.aborted) return;
        elected.current = true;
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      })
      .catch(() => undefined);
    return () => {
      elected.current = false;
      abort.abort();
      release?.();
    };
  }, [name, alone, able]);
  return elected;
}
