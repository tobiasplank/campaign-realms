/**
 * Lets the card of the opened own character follow its sheet
 * (src/lib/characters/cardFollow.ts): once per opening, and only for the
 * sheet the page was opened with.
 */
import { useEffect, useRef } from 'react';
import { followedCard, followSheet, type CardToFollow } from '../../lib/characters/cardFollow';
import type { Identity } from '../../lib/crypto/identity';

/** Another window may be between storing the sheet and the card right now; it finishes first */
const OTHER_WINDOW_MS = 10_000;

/**
 * `follow`: null while the sheet isn't open, isn't valid yet or waits for
 * somebody; `revision`: of the sheet that is open, null before that
 */
export function useCardFollow(follow: CardToFollow | null, revision: number | null, identity: Identity, onStored: () => Promise<void>): void {
  const tried = useRef(false);
  /** Revision of the sheet the page was opened with */
  const first = useRef<number | null>(null);
  useEffect(() => {
    first.current ??= revision;
    if (!follow || tried.current) return;
    // A sheet that came in later belongs to a window that stores its card itself
    if (first.current !== revision || !followedCard(follow)) return;
    const timer = window.setTimeout(() => {
      tried.current = true;
      void followSheet(follow, identity)
        .then((stored) => (stored ? onStored() : undefined))
        .catch((err: unknown) => console.error('[characters] Loading the updated card failed:', err));
    }, OTHER_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [follow, revision, identity, onStored]);
}
