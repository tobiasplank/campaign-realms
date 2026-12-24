/**
 * Names of places on the map (plan 09, building plan 3): they lie on it like
 * ink, so they keep their spot and their size in the picture and grow and
 * shrink with it. The style writes them at the size they have on a map shown
 * `DRAWN_FOR` pixels long. Pure.
 */
import type { MapSize } from '../tiles';

/** Length of the whole map on a computer's screen, where names look right in the size maps.late.css gives them */
const DRAWN_FOR = 1120;

/** Size of a name for each step of the map's scale: on the screen it is `scale * inkScale(size)` times the written one */
export const inkScale = (size: MapSize): number => Math.max(size.width, size.height) / DRAWN_FOR;
