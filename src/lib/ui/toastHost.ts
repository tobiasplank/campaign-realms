/**
 * Keeps the toaster in reach while modal dialogs are open ([UI-3]). A modal
 * dialog covers and disables everything outside it, whatever its z-index, so
 * the toaster moves into the topmost one, as a popover above it, and back to
 * the page before the dialog's content is gone. Where it stands there decides
 * `toastPlace`.
 */
import { toastPlace, type Box, type Taken } from './toastPlace';

const FIELDS = 'input, select, textarea, [contenteditable="true"]';
const CONTROLS = `button, a[href], [role="button"], ${FIELDS}`;
/** A covered button, or the field one types in, costs more than another field, which can be scrolled away from under the message */
const BUTTON_WEIGHT = 10;

const isModal = (node: Node): node is HTMLDialogElement => node instanceof HTMLDialogElement && node.isConnected && node.matches(':modal');

/** The part of the page one can see: without the phone's keyboard, in the coordinates of fixed elements */
function visibleArea(): Box {
  const view = window.visualViewport;
  if (!view) return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  return { left: view.offsetLeft, top: view.offsetTop, right: view.offsetLeft + view.width, bottom: view.offsetTop + view.height };
}

/** What the dialog's controls take on the screen; those scrolled out of sight don't count */
function takenBy(host: HTMLElement, root: HTMLElement): Taken[] {
  const taken: Taken[] = [];
  for (const control of host.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (root.contains(control)) continue;
    let { left, top, right, bottom } = control.getBoundingClientRect();
    for (let parent = control.parentElement; parent && host.contains(parent); parent = parent.parentElement) {
      if (getComputedStyle(parent).overflowY === 'visible') continue;
      const clip = parent.getBoundingClientRect();
      left = Math.max(left, clip.left);
      top = Math.max(top, clip.top);
      right = Math.min(right, clip.right);
      bottom = Math.min(bottom, clip.bottom);
    }
    if (right > left && bottom > top) taken.push({ left, top, right, bottom, weight: control.matches(FIELDS) && control !== document.activeElement ? 1 : BUTTON_WEIGHT });
  }
  return taken;
}

export interface ToastHost {
  /** Call after a toast came or left: raises the toaster above what opened since and finds its place */
  changed: () => void;
}

/** `list` holds the toasts; `onMove` runs before the toaster leaves its place */
export function followDialogs(root: HTMLElement, list: HTMLElement, onMove: () => void): ToastHost {
  const home = root.parentElement;
  // Dialogs in the order they opened; the last one is on top
  const open = new Set<HTMLDialogElement>([...document.querySelectorAll('dialog')].filter(isModal));
  if (!home || typeof root.showPopover !== 'function') return { changed: () => undefined };

  const place = () => {
    const host = root.parentElement;
    if (!host || host === home || list.childElementCount === 0) return;
    const heightAt = (width: number) => {
      root.style.setProperty('--realm-toaster-width', `${width}px`);
      return list.offsetHeight;
    };
    const { left, top, width } = toastPlace(visibleArea(), host.getBoundingClientRect(), takenBy(host, root), heightAt);
    root.style.setProperty('--realm-toaster-left', `${left}px`);
    root.style.setProperty('--realm-toaster-top', `${top}px`);
    root.style.setProperty('--realm-toaster-width', `${width}px`);
  };

  // Watches for a dialog that is taken out of the page with the toaster inside
  const removals = new MutationObserver(() => {
    if (!root.isConnected) follow();
  });

  // Content that arrives later, or a step with other buttons
  const sizes = new ResizeObserver(place);

  const follow = () => {
    for (const dialog of open) if (!isModal(dialog)) open.delete(dialog);
    const target = [...open].at(-1) ?? home;
    if (root.parentElement === target && root.isConnected) return;
    onMove();
    sizes.disconnect();
    target.append(root);
    if (target === home) {
      removals.disconnect();
      root.removeAttribute('popover');
      return;
    }
    removals.observe(document.body, { childList: true, subtree: true });
    root.setAttribute('popover', 'manual');
    root.showPopover();
    sizes.observe(target);
    place();
  };

  new MutationObserver((records) => {
    let changed = false;
    for (const { target } of records) {
      if (!(target instanceof HTMLDialogElement)) continue;
      changed = true;
      // Opened again, a dialog is on top again
      open.delete(target);
      if (isModal(target)) open.add(target);
    }
    if (changed) follow();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['open'], subtree: true });

  window.visualViewport?.addEventListener('resize', place);
  window.visualViewport?.addEventListener('scroll', place);
  window.addEventListener('resize', place);
  follow();

  return {
    changed: () => {
      const host = root.parentElement;
      if (!host || host === home) return;
      // A drawer opened in the dialog after the toaster lies above it; showing it again puts it on top
      const others = [...host.querySelectorAll('[popover]:popover-open')].some((other) => other !== root);
      if (others && !root.contains(document.activeElement)) {
        root.hidePopover();
        root.showPopover();
      }
      place();
    },
  };
}
