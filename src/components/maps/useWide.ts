/** Whether the column of an open map has room beside it (640px and more, as everywhere in the workspace) */
import { useSyncExternalStore } from 'react';

const query = () => window.matchMedia('(min-width: 40rem)');

function listen(onChange: () => void): () => void {
  const wide = query();
  wide.addEventListener('change', onChange);
  return () => wide.removeEventListener('change', onChange);
}

export const useWide = (): boolean => useSyncExternalStore(
  listen,
  () => query().matches,
  () => true,
);
