/**
 * A view inside a page outside a campaign that takes the page's place on
 * phones (an open entry of "Your content"): the title upon the painting says
 * what is open, and the cross leads back to the page instead of away from it.
 * The browser's own way back does the same; the address stays, because it
 * would tell the server what is open ([SEC-1]). `PictureLayout.astro` draws
 * the title.
 */
import { useEffect, useRef, useState } from 'react';
import { pagePlace } from '../../lib/ui/pagePlace';
import { isObject } from '../../lib/validate';

const MARK = 'pageView';
const isMarked = (): boolean => {
  const state: unknown = window.history.state;
  return isObject(state) && state[MARK] === true;
};

/**
 * `view` null: the page itself. Returns what a row calls when it is tapped, so
 * the page is back at that place once the view closes.
 */
export function usePageView(view: { title: string; intro: string } | null, onClose: () => void): () => void {
  const [place] = useState(() => pagePlace({ y: () => window.scrollY, to: (top) => window.scrollTo({ top }) }));
  const close = useRef(onClose);
  close.current = onClose;
  const open = view !== null;
  const title = view?.title;
  const intro = view?.intro;

  // Loaded again while a view was open: nothing is open now, so the step in the history means nothing
  useEffect(() => {
    if (isMarked()) window.history.replaceState({ ...window.history.state, [MARK]: false }, '');
  }, []);

  useEffect(() => {
    if (!open) return;
    const state: unknown = window.history.state;
    if (!isMarked()) window.history.pushState({ ...(isObject(state) ? state : {}), [MARK]: true }, '');
    window.scrollTo({ top: 0 });
    const cross = document.querySelector('[data-page-close]');
    const onCross = (event: Event) => {
      event.preventDefault();
      window.history.back();
    };
    const onBack = () => close.current();
    cross?.addEventListener('click', onCross);
    window.addEventListener('popstate', onBack);
    return () => {
      cross?.removeEventListener('click', onCross);
      window.removeEventListener('popstate', onBack);
      // Closed otherwise (a wider window): the step in the history goes with it
      if (isMarked()) window.history.back();
      window.requestAnimationFrame(place.back);
    };
  }, [open, place]);

  useEffect(() => {
    const heading = document.querySelector<HTMLElement>('[data-page-title]');
    const line = document.querySelector('[data-page-intro]');
    if (!open || !heading || !line) return;
    const own = [heading.textContent, line.textContent];
    heading.textContent = title ?? '';
    line.textContent = intro ?? '';
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    return () => {
      [heading.textContent, line.textContent] = own;
      heading.removeAttribute('tabindex');
    };
  }, [open, title, intro]);

  return place.leave;
}
