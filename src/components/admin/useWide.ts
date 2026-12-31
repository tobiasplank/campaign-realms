/** Whether the admin area shows its wide layout (64rem, as in admin.css); the server renders the phone's */
import { useSyncExternalStore } from 'react';

const WIDE = '(min-width: 64rem)';

const subscribe = (changed: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};

export const useWide = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => false);
