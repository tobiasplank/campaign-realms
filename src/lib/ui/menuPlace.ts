/**
 * Where an open menu goes (ActionMenu, FB of 2026-12-27): below its button,
 * above it when there is more room, always inside the window. A menu longer
 * than that room scrolls.
 */

/** Between the menu and its button, and at least between the menu and the window's edge */
const GAP = 6;
const EDGE = 8;

interface Size {
  width: number;
  height: number;
}

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** A button none of which shows any more in one of the areas around it */
export const outOfSight = (button: Box, areas: readonly Box[]): boolean =>
  areas.some((area) => button.bottom <= area.top || button.top >= area.bottom || button.right <= area.left || button.left >= area.right);

/** `align`: the edge the menu shares with its button where the window leaves room for that */
export function menuPlace(trigger: Box, menu: Size, view: Size, align: 'left' | 'right'): { left: number; top: number; maxHeight: number } {
  const below = view.height - EDGE - trigger.bottom - GAP;
  const above = trigger.top - GAP - EDGE;
  const up = menu.height > below && above > below;
  const maxHeight = Math.max(0, up ? above : below);
  const height = Math.min(menu.height, maxHeight);

  const last = view.width - EDGE - menu.width;
  const fits = (left: number) => left >= EDGE && left <= last;
  const [wanted, other] = align === 'right' ? [trigger.right - menu.width, trigger.left] : [trigger.left, trigger.right - menu.width];
  const left = fits(wanted) || !fits(other) ? Math.max(EDGE, Math.min(wanted, last)) : other;

  return { left, top: up ? trigger.top - GAP - height : trigger.bottom + GAP, maxHeight };
}
