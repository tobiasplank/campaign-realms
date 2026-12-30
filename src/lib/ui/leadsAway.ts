/**
 * Whether a click on a link leaves the page in this tab, so a form with
 * something typed in it asks first (useUnsaved.tsx; redesign, plan
 * 20261230_plan_redesign_foundation.md).
 */
export function leadsAway(link: { href: string; target: string; download: string }, here: string): boolean {
  if (link.download || (link.target && link.target !== '_self')) return false;
  const [to, from] = [URL.parse(link.href), URL.parse(here)];
  if (!to || !from || !/^https?:$/.test(to.protocol)) return false;
  // Another place on the same page
  return !(link.href.includes('#') && to.origin === from.origin && to.pathname === from.pathname && to.search === from.search);
}
