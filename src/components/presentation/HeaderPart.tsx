/** Puts something into the head of "Handouts" (MaterialsHeader.astro), which the server renders */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export default function HeaderPart({ place, children }: { place: 'line' | 'actions'; children: ReactNode }) {
  const target = document.querySelector(`[data-materials-${place}]`);
  return target && createPortal(children, target);
}
