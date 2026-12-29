/**
 * Brings an element into view and flashes it briefly (feedback 3.4: jump to
 * the open point instead of the top of the page). Waits a few frames for the
 * element, because it may belong to a step that is only now rendering.
 */
import { scrollBehavior } from './motion';

const FLASH_MS = 1600;
const MAX_FRAMES = 60;

/** Centers what fits the window; anything taller starts at its top, or its heading would stand above the edge */
export const blockFor = (height: number, windowHeight: number): ScrollLogicalPosition => (height > windowHeight * 0.75 ? 'start' : 'center');

export function flashElement(element: Element): void {
  element.scrollIntoView({ behavior: scrollBehavior(), block: blockFor(element.getBoundingClientRect().height, window.innerHeight) });
  element.removeAttribute('data-flash');
  // Restart the animation when the same element is flashed twice.
  void (element as HTMLElement).offsetWidth;
  element.setAttribute('data-flash', 'true');
  window.setTimeout(() => element.removeAttribute('data-flash'), FLASH_MS);
  const focusable = element.matches('input, select, textarea, button, [tabindex]')
    ? (element as HTMLElement)
    : element.querySelector<HTMLElement>('input:not([disabled]), select, textarea, button:not([disabled])');
  focusable?.focus({ preventScroll: true });
}

/**
 * Finds `selector` (now or within the next frames) and flashes it. Two frames
 * later, because a view that has just opened first scrolls to its own top.
 */
export function focusTarget(selector: string, root: ParentNode = document): void {
  let frames = 0;
  const tick = () => {
    const element = root.querySelector(selector);
    if (element) requestAnimationFrame(() => requestAnimationFrame(() => flashElement(element.isConnected ? element : (root.querySelector(selector) ?? element))));
    else if (frames++ < MAX_FRAMES) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
