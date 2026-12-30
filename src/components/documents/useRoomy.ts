/** Whether folders, papers and the chosen paper stand beside each other (64rem and more, as in documents.css) */
import { useSyncExternalStore } from 'react';

const query = () => window.matchMedia('(min-width: 64rem)');

function listen(onChange: () => void): () => void {
  const roomy = query();
  roomy.addEventListener('change', onChange);
  return () => roomy.removeEventListener('change', onChange);
}

export const useRoomy = (): boolean => useSyncExternalStore(
  listen,
  () => query().matches,
  () => true,
);
