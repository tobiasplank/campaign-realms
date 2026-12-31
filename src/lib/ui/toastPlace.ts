/**
 * Where toasts stand ([UI-3]): the place that covers no button, link or field
 * of the page or of the open dialog. Pure geometry, the elements
 * are read in `toastHost.ts`.
 */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Something the toasts should not cover, and how bad it is when nothing else is left */
export interface Taken extends Box {
  weight: number;
  /** A bar at the edge of the page, or something just come up to be read (the card with a roll): above it is better than over it, however far up */
  clear?: true;
}

export interface ToastPlace {
  left: number;
  top: number;
  width: number;
}

/** Distance to the edges of the visible area and to what must stay free */
const EDGE = 16;
const GAP = 6;
const WIDTH_MAX = 416;
/** Below this width a message breaks into too many lines */
const WIDTH_MIN = 200;
const STEP = 8;
/** How far up a message may stand on a page */
const PAGE_PART = 0.45;
/** A bar takes no more of the height than this */
const BAR_PART = 0.4;

/** Lines a message may take beside its buttons */
const LINES_MAX = 3;
/** Narrower than this (rem) a column of text beside a button reads badly */
const COLUMN_MIN = 11;
/** Whether the buttons of a message go below its text: `lines` it takes beside them, in a column of `rem` */
export const stacks = (lines: number, rem: number): boolean => lines > LINES_MAX || (lines > 1 && rem < COLUMN_MIN);

function overlap(a: Box, b: Box): number {
  const width = Math.min(a.right, b.right + GAP) - Math.max(a.left, b.left - GAP);
  const height = Math.min(a.bottom, b.bottom + GAP) - Math.max(a.top, b.top - GAP);
  return width > 0 && height > 0 ? width * height : 0;
}

/** Whether something that stays while the page scrolls is a bar (the phone's menu, "Save", the cart, what runs) and no panel beside the page */
export const isBar = (box: Box, area: Box): boolean => box.bottom - box.top <= (area.bottom - area.top) * BAR_PART;

/** How much of `taken` a box covers, by weight */
export const covered = (box: Box, taken: readonly Taken[]): number => taken.reduce((sum, other) => sum + overlap(box, other) * other.weight, 0);

/**
 * The first free place, otherwise the one that covers least: the usual corner
 * at the bottom right, the same corner beside the dialog, the top (beside the
 * dialog's close button, so narrower there), then downwards from the top.
 * On a page (`dialog` null) it is the corner, then upwards from it, but only
 * in the lower part, so that messages stay near where they always are; further
 * up only where they would cover something `clear` otherwise.
 * `dialog` is the dialog's own box, `area` is the part of the page one can see (without the phone's keyboard),
 * `heightAt` the height the toasts take at a width.
 */
export function toastPlace(area: Box, dialog: Box | null, taken: readonly Taken[], heightAt: (width: number) => number): ToastPlace {
  const full = Math.max(0, Math.min(WIDTH_MAX, area.right - area.left - 2 * EDGE));
  const fullHeight = heightAt(full);
  const right = area.right - EDGE;
  const lowest = Math.max(area.top + EDGE, area.bottom - EDGE - fullHeight);
  const candidates: { place: ToastPlace; height: number }[] = [];
  const add = (left: number, top: number, width: number, height: number) => candidates.push({ place: { left, top, width }, height });

  add(right - full, lowest, full, fullHeight);
  if (!dialog) {
    for (let y = lowest - STEP; y >= area.bottom - (area.bottom - area.top) * PAGE_PART; y -= STEP) add(right - full, y, full, fullHeight);
  } else {
    const beside = right - dialog.right - GAP;
    if (beside >= WIDTH_MIN && beside < full) {
      const height = heightAt(beside);
      if (height <= area.bottom - area.top - 2 * EDGE) add(right - beside, area.bottom - EDGE - height, beside, height);
    }
    add(right - full, area.top + EDGE, full, fullHeight);
    // Beside a control at the right edge of the top rows (the close button)
    const top = { left: right - full, right, top: area.top + EDGE, bottom: area.top + EDGE + fullHeight };
    const corner = taken.filter((box) => overlap(top, box) > 0 && box.left > (area.left + area.right) / 2);
    if (corner.length > 0) {
      const edge = Math.min(...corner.map((box) => box.left)) - GAP;
      const left = Math.max(area.left + EDGE, edge - WIDTH_MAX);
      const width = edge - left;
      if (width >= WIDTH_MIN) {
        const height = heightAt(width);
        if (area.top + EDGE + height <= area.bottom) add(left, area.top + EDGE, width, height);
      }
    }
    for (let y = area.top + EDGE + STEP; y < lowest; y += STEP) add(right - full, y, full, fullHeight);
  }

  let best: ToastPlace | null = null;
  let least = Infinity;
  const boxOf = ({ left, top, width }: ToastPlace, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
  const higher = () => {
    if (dialog || !best || covered(boxOf(best, fullHeight), taken.filter(({ clear }) => clear)) === 0) return [];
    const from = Math.min(...candidates.map(({ place }) => place.top)) - STEP;
    return Array.from({ length: Math.max(0, Math.floor((from - area.top - EDGE) / STEP) + 1) }, (_, step) => ({ place: { left: right - full, top: from - step * STEP, width: full }, height: fullHeight }));
  };
  for (const look of [() => candidates, higher]) for (const { place, height } of look()) {
    const now = covered(boxOf(place, height), taken);
    if (now < least) {
      best = place;
      least = now;
    }
    if (now === 0) break;
  }
  return best ?? { left: right - full, top: lowest, width: full };
}
