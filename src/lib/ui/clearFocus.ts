/**
 * What the Tab key reaches stands clear of the header, the phone's bar and
 * bars of the page (their room is the `scroll-padding` of what scrolls,
 * campaign-head.css and global.css). Browsers do this differently: some leave
 * a control where it is as long as a little of it shows.
 */

/** A higher part (an editor) would jump to one of its edges instead of staying where it is read */
const HEIGHT_SHARE = 0.6;

/** Scrolls as little as needed; nothing moves when the element stands clear already */
export function bringClear(element: Element | null, windowHeight: number): void {
  if (!element || element.getBoundingClientRect().height > windowHeight * HEIGHT_SHARE) return;
  element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
}

export function keepFocusClear(): void {
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    // The focus moves after this event
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) bringClear(document.activeElement, window.innerHeight);
    });
  });
}
