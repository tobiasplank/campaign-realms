/**
 * Reduced motion ([A11Y-4], audit WP-18): the operating system's preference
 * and the app setting (`data-reduced-motion` on <html>) both turn off smooth
 * scrolling; CSS covers animations and transitions in global.css.
 */
export function reducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  return document.documentElement.dataset.reducedMotion === 'true' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The `behavior` for scrollIntoView / scrollTo calls */
export function scrollBehavior(): ScrollBehavior {
  return reducedMotion() ? 'auto' : 'smooth';
}
