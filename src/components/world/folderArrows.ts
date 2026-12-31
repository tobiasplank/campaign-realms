/**
 * The keys of a list of folders with lines (`.realm-folders`, src/styles/world.css):
 * the world register and the views of the wiki (redesign, plan
 * 20261230_plan_redesign_foundation.md).
 */
import type { KeyboardEvent } from 'react';
import '../../styles/world.css';

/** Arrow keys as in a file manager: up and down between the names, right opens, left closes or goes up */
export function folderArrows(event: KeyboardEvent<HTMLUListElement>) {
  const at = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.realm-folder-name') : null;
  if (!at || event.altKey || event.ctrlKey || event.metaKey) return;
  const names = [...event.currentTarget.querySelectorAll<HTMLElement>('.realm-folder-name')];
  const fold = at.parentElement?.querySelector<HTMLElement>('.realm-folder-fold');
  const isOpen = fold?.getAttribute('aria-expanded') === 'true';
  const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (step) names[names.indexOf(at) + step]?.focus();
  else if (event.key === 'ArrowRight' && fold) {
    if (isOpen) names[names.indexOf(at) + 1]?.focus();
    else fold.click();
  } else if (event.key === 'ArrowLeft') {
    if (fold && isOpen) fold.click();
    else at.closest('ul')?.closest('li')?.querySelector<HTMLElement>('.realm-folder-name')?.focus();
  } else return;
  event.preventDefault();
}
