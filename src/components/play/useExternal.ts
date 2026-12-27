/**
 * A newer play state from elsewhere takes the place of the shown one (DM
 * roles at a player's sheet: the player's device stored one). Each counts
 * once: when the sheet itself changes (an item was used up), the one known
 * already must not come back over what was changed here since.
 */
import { useEffect, useRef } from 'react';

export function useExternal<T>(external: T | null, update: (next: T) => void): void {
  const taken = useRef<T | null>(null);
  useEffect(() => {
    if (external === null || external === taken.current) return;
    taken.current = external;
    update(external);
  }, [external, update]);
}
