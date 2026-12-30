/** Puts something into the head of a page (ModuleHeader.astro with `data-head-line` and `data-head-actions`), which the server renders */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export default function HeaderPart({ place, children }: { place: 'line' | 'actions'; children: ReactNode }) {
  const target = document.querySelector(`[data-head-${place}]`);
  return target && createPortal(children, target);
}
