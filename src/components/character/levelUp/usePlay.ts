/**
 * Plays the painted moments of a level up (redesign, step 17). The movement
 * itself is CSS (level-up.css) and stands under `data-play`: `wait` holds it at
 * its start until the pictures are there, `on` lets it run, and without the
 * attribute everything stands at its end. So a press shows the end at once,
 * and with reduced motion nothing ever moves.
 */
import { useCallback, useEffect, useState, type RefObject } from 'react';
import { reducedMotion } from '../../../lib/ui/motion';

export type Play = 'wait' | 'on' | undefined;

/** Longer than this no picture is waited for */
const PICTURES_MS = 1500;

export function usePlay(place: RefObject<HTMLElement | null>): { play: Play; skip: () => void } {
  const [play, setPlay] = useState<Play>(() => (reducedMotion() ? undefined : 'wait'));
  useEffect(() => {
    if (play !== 'wait') return;
    const start = () => setPlay((current) => (current === 'wait' ? 'on' : current));
    const timer = window.setTimeout(start, PICTURES_MS);
    const pictures = [...(place.current?.querySelectorAll('img') ?? [])];
    // A picture that fails is no reason to wait
    void Promise.allSettled(pictures.map((picture) => picture.decode())).then(start);
    return () => window.clearTimeout(timer);
  }, [play, place]);
  return { play, skip: useCallback(() => setPlay(undefined), []) };
}
