/**
 * Where the dice stand on a campaign page: in the header, on phones in the
 * head of the chat; on an own character's sheet in the navbar ("always"); elsewhere nowhere (null) and the button floats. A page
 * with dice of its own (the running fight sends its rolls there) takes the
 * place, and the one every campaign page has steps back.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { WIDE_WORKSPACE } from '../../lib/ui/media';

let own = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribeOwn = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const subscribeWidth = (listener: () => void) => {
  const query = window.matchMedia(WIDE_WORKSPACE);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
};

/** `general`: the dice of every campaign page. `taken`: another part of the page shows its own */
export function useDicePlace(general: boolean): { place: Element | null; taken: boolean } {
  const wide = useSyncExternalStore(subscribeWidth, () => window.matchMedia(WIDE_WORKSPACE).matches);
  const others = useSyncExternalStore(subscribeOwn, () => own);
  const [places] = useState(() => ({ head: document.querySelector('[data-dice]'), always: document.querySelector('[data-dice="always"]'), chat: document.querySelector('[data-dice-chat]') }));
  useEffect(() => {
    if (general) return;
    own += 1;
    changed();
    return () => {
      own -= 1;
      changed();
    };
  }, [general]);
  return { place: wide ? places.head : (places.always ?? places.chat), taken: general && others > 0 };
}
