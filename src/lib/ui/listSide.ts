/**
 * Whether the list of a combobox opens above its field (ComboboxField, FB of
 * 2026-12-29): a wizard cuts off what reaches below its edge, and nothing
 * scrolls there. Below is the normal case.
 */

interface Span {
  top: number;
  bottom: number;
}

const meet = (a: Span, b: Span): Span => ({ top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) });

/**
 * `areas`: what cuts off or scrolls around the field. Where the window has no
 * room on either side, the areas alone decide: the page can still be scrolled.
 */
export function opensAbove(field: Span, height: number, window: Span, areas: readonly Span[]): boolean {
  const around = areas.reduce(meet, { top: -Infinity, bottom: Infinity });
  for (const room of [meet(around, window), around]) {
    if (field.bottom + height <= room.bottom) return false;
    if (field.top - height >= room.top) return true;
  }
  return false;
}
