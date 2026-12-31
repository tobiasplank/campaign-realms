/**
 * A picture that flies from one place to another once something really
 * changed hands (redesign step 19, animation "Tauschen, Verteilen, Truhe"):
 * a copy travels in an arc, the place it reaches answers. Nothing happens
 * with reduced motion or where one of the two is not on the page.
 */
import { reducedMotion } from './motion';

const FLIGHT_MS = 820;
/** Between two pieces that set off together */
export const FLIGHT_GAP_MS = 110;

/** The place that something reached or left answers shortly */
export function pulse(element: Element | null, scale = 1.14): void {
  if (!element || reducedMotion()) return;
  element.animate([{ transform: 'none' }, { transform: `scale(${scale})`, offset: 0.4 }, { transform: 'none' }], { duration: 320, easing: 'ease-out' });
}

/** Ends when the piece has arrived, at once where nothing flies */
export async function fly(from: Element | null, to: Element | null, { delay = 0, duration = FLIGHT_MS, scale = 0.6 }: { delay?: number; duration?: number; scale?: number } = {}): Promise<void> {
  if (!from || !to || reducedMotion()) return;
  const start = from.getBoundingClientRect();
  const end = to.getBoundingClientRect();
  if (start.width === 0 || end.width === 0) return;
  const piece = from.cloneNode(true) as HTMLElement;
  piece.setAttribute('aria-hidden', 'true');
  piece.removeAttribute('id');
  Object.assign(piece.style, { position: 'fixed', left: '0', top: '0', width: `${start.width}px`, height: `${start.height}px`, margin: '0', zIndex: '2000', pointerEvents: 'none' });
  // A window lies above everything else on the page: its pieces fly within it
  const host = to.closest('dialog[open]') ?? from.closest('dialog[open]') ?? document.body;
  host.append(piece);
  // Where a parent moves the origin of fixed elements, that is taken off again
  const origin = piece.getBoundingClientRect();
  const at = (x: number, y: number, size: number, turn: number) => `translate(${x - origin.left}px, ${y - origin.top}px) rotate(${turn}deg) scale(${size})`;
  const goal = { x: end.left + (end.width - start.width) / 2, y: end.top + (end.height - start.height) / 2 };
  const top = Math.min(start.top, goal.y) - 48;
  try {
    await piece.animate(
      [
        { transform: at(start.left, start.top, 1, 0), opacity: 1 },
        { transform: at((start.left + goal.x) / 2, top, 0.95, 12), opacity: 1, offset: 0.45 },
        { transform: at(goal.x, goal.y, scale, 0), opacity: 1, offset: 0.92 },
        { transform: at(goal.x, goal.y, scale * 0.8, 0), opacity: 0 },
      ],
      { duration, delay, easing: 'cubic-bezier(0.4, 0, 0.3, 1)', fill: 'both' },
    ).finished;
    pulse(to);
  } catch {
    // The page took the piece away; whoever waits goes on
  } finally {
    piece.remove();
  }
}
