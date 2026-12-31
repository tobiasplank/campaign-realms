/**
 * ModuleNew: the one main action of an area ("New quest", "New entry") on
 * phones and tablets, at the bottom of the window in every area, however much
 * stands above it. It makes room while someone reads on and comes back on the
 * way up; at the start and at the end of the page it always shows.
 *
 * Wider windows show the same action beside the title, which the area does
 * itself. Whatever completes something (save, cart, end turn) never goes away
 * and has bars of its own. Look: styles/campaign.css.
 */
import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { atPageEdge } from '../../lib/ui/scrollAway';
import { useScrollAway } from '../../lib/ui/useScrollAway';
import '../../styles/campaign.css';

const stays = (bar: HTMLElement, box: Element) => atPageEdge(box, bar.offsetHeight);

export default function ModuleNew({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const away = useScrollAway(bar, stays);
  // Last in what scrolls, not where the area ends: so it stands in the same place on every page
  const page = document.querySelector('[data-area-scroll]');
  return (
    page &&
    createPortal(
      <div ref={bar} className="realm-module-new" data-away={away}>
        {children}
      </div>,
      page,
    )
  );
}
