/**
 * Whether a list and what is open of it stand side by side (`.realm-split` in
 * campaign.css, 1024px and more). Narrower, one takes the place of the other
 * (redesign, plan 20261230_plan_redesign_foundation.md).
 */
import { useSyncExternalStore } from 'react';

const query = () => window.matchMedia('(min-width: 64rem)');

function listen(onChange: () => void): () => void {
  const wide = query();
  wide.addEventListener('change', onChange);
  return () => wide.removeEventListener('change', onChange);
}

export const useSplit = (): boolean => useSyncExternalStore(listen, () => query().matches);
