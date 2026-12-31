/** How many columns the shops have room for: by their own width, which the open session cockpit takes from */
import { useLayoutEffect, useState, type RefObject } from 'react';
import type { ShopRoom } from './context';

const REM = 16;

export const roomFor = (width: number): ShopRoom => (width >= 64 * REM ? 'three' : width >= 44 * REM ? 'two' : 'one');

export function useRoom(place: RefObject<HTMLElement | null>): ShopRoom | null {
  const [room, setRoom] = useState<ShopRoom | null>(null);
  useLayoutEffect(() => {
    const element = place.current;
    if (!element) return;
    setRoom(roomFor(element.clientWidth));
    const observer = new ResizeObserver(() => setRoom(roomFor(element.clientWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [place]);
  return room;
}
