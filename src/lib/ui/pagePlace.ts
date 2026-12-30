/**
 * The place in a list while an entry takes the page (usePageView.ts). A short
 * entry makes the page shorter than the place, and the browser then moves up
 * by itself: so the place is taken when the entry is chosen, before it shows.
 */
interface Scroller {
  y: () => number;
  to: (top: number) => void;
}

export interface PagePlace {
  /** An entry was chosen; the list still shows */
  leave: () => void;
  /** The list shows again */
  back: () => void;
}

export function pagePlace(page: Scroller): PagePlace {
  let place: number | null = null;
  return {
    leave: () => {
      place = page.y();
    },
    back: () => {
      if (place !== null) page.to(place);
      place = null;
    },
  };
}
