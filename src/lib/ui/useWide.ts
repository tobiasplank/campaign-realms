/** Whether the window at a place has room beside it (640px and more, as everywhere in the workspace, or from another width on) */
import { useMemo, useSyncExternalStore } from 'react';

function watch(from: string) {
  const query = () => window.matchMedia(`(min-width: ${from})`);
  return {
    matches: () => query().matches,
    listen(onChange: () => void): () => void {
      const wide = query();
      wide.addEventListener('change', onChange);
      return () => wide.removeEventListener('change', onChange);
    },
  };
}

export function useWide(from = '40rem'): boolean {
  const { listen, matches } = useMemo(() => watch(from), [from]);
  return useSyncExternalStore(listen, matches, () => true);
}
