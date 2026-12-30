/**
 * Whether a list and what is open of it stand side by side (`.realm-split` in
 * campaign.css, 1024px and more). Narrower, one takes the place of the other
 * (redesign, plan 20261230_plan_redesign_foundation.md).
 */
import { useSyncExternalStore } from 'react';

function listener(width: string) {
  const query = () => window.matchMedia(`(min-width: ${width})`);
  return {
    listen: (onChange: () => void) => {
      const wide = query();
      wide.addEventListener('change', onChange);
      return () => wide.removeEventListener('change', onChange);
    },
    read: () => query().matches,
  };
}

const LISTENERS = { '22.5rem': listener('22.5rem'), '30rem': listener('30rem'), '64rem': listener('64rem'), '80rem': listener('80rem') };

/** Whether the window is at least this wide */
export function useAtLeast(width: keyof typeof LISTENERS): boolean {
  const { listen, read } = LISTENERS[width];
  return useSyncExternalStore(listen, read);
}

export const useSplit = (): boolean => useAtLeast('64rem');
