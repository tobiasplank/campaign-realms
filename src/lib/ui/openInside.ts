/**
 * A click on a link whose target this page can show itself: `open` runs instead
 * of a page load, while a new tab or window still opens as the browser does.
 */
import type { MouseEvent } from 'react';

export function openInside(event: MouseEvent, open: () => void): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  event.preventDefault();
  open();
}
