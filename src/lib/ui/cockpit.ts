/**
 * Opening the cockpit sidebar from elsewhere (plan
 * 20261215_plan_play_streams_and_casting.md, phase P5): the dashboard's
 * "See all" sends an event the sidebar script (expands the sidebar) and
 * the cockpit chat (selects the filter) listen to.
 */
import { isObject } from '../validate';

/** Filters of the cockpit stream; "See all" on the dashboard opens the cockpit with one */
export const COCKPIT_TABS = ['all', 'chat', 'roll', 'encounter'] as const;
export type CockpitTab = (typeof COCKPIT_TABS)[number];

/** Event that opens the cockpit sidebar with a filter (dashboard "See all") */
export const OPEN_COCKPIT_EVENT = 'realm:open-cockpit';

export const openCockpit = (tab: CockpitTab): void => {
  window.dispatchEvent(new CustomEvent(OPEN_COCKPIT_EVENT, { detail: { tab } }));
};

/** The filter an open-cockpit event asks for; null for anything else */
export function cockpitTabOf(event: Event): CockpitTab | null {
  if (!(event instanceof CustomEvent)) return null;
  const detail: unknown = event.detail;
  return isObject(detail) ? (COCKPIT_TABS.find((candidate) => candidate === detail.tab) ?? null) : null;
}

/**
 * On phones the open cockpit lies over the page. Says so now and after every
 * change, for hints that must not stand unseen below it; returns the end of
 * watching.
 */
export function watchCockpitCover(onChange: (covers: boolean) => void): () => void {
  const sidebar = document.getElementById('dm-workspace-sidebar');
  const tell = () => onChange(sidebar?.dataset.mobileOpen === 'true');
  tell();
  if (!sidebar) return () => {};
  const observer = new MutationObserver(tell);
  observer.observe(sidebar, { attributeFilter: ['data-mobile-open'] });
  return () => observer.disconnect();
}
