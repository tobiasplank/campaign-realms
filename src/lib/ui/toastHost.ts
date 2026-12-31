/**
 * What the toaster (toast.ts) needs beside showing messages ([UI-3]), loaded
 * after the page. It keeps them in reach while modal dialogs are open: such a
 * dialog covers and disables everything outside it, whatever its z-index, so
 * the toaster moves into the topmost one, as a popover above it, and back to
 * the page before the dialog's content is gone. It finds the place where they
 * cover no button (`toastPlace`), and it reads them out.
 */
import { PLACE_TOASTS } from './toast';
import { covered, toastPlace, type Box, type Taken } from './toastPlace';

const FIELDS = 'input, select, textarea, [role="combobox"], [contenteditable="true"]';
/** Something a message must not lie over at all, also while it still fades in (the card with a roll) */
const KEEP_CLEAR = '[data-keep-clear]';
const CONTROLS = `button, a[href], [role="button"], ${KEEP_CLEAR}, ${FIELDS}`;
/** A covered button, or the field one types in, costs more than another field, which can be scrolled away from under the message */
const BUTTON_WEIGHT = 10;
/** Less than this left to scroll frees no button */
const STILL = 80;

const isModal = (node: Node): node is HTMLDialogElement => node instanceof HTMLDialogElement && node.isConnected && node.matches(':modal');

/** The part of the page one can see: without the phone's keyboard, in the coordinates of fixed elements */
function visibleArea(): Box {
  const view = window.visualViewport;
  if (!view) return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  return { left: view.offsetLeft, top: view.offsetTop, right: view.offsetLeft + view.width, bottom: view.offsetTop + view.height };
}

/**
 * What the controls of a page or dialog take on the screen; those scrolled
 * out of sight or hidden don't count. On a page (`page`) also those don't that
 * one can scroll away from under a message: full pages would push it anywhere.
 */
function takenBy(host: HTMLElement, root: HTMLElement, area: Box, page: boolean): Taken[] {
  const taken: Taken[] = [];
  for (const control of host.querySelectorAll<HTMLElement>(CONTROLS)) {
    let { left, top, right, bottom } = control.getBoundingClientRect();
    if (right <= area.left || left >= area.right || bottom <= area.top || top >= area.bottom) continue;
    if (root.contains(control) || (!control.matches(KEEP_CLEAR) && control.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false)) continue;
    // Stays where it is when the page scrolls, or nothing more scrolls
    let stays = !page;
    let moves = false;
    for (let parent: HTMLElement | null = control; parent && (page || host.contains(parent)); parent = parent.parentElement) {
      const { overflowY, position } = getComputedStyle(parent);
      if (position === 'fixed' || position === 'sticky') stays ||= !moves;
      const scroller = parent === document.documentElement;
      if ((scroller || overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight - parent.clientHeight - parent.scrollTop > STILL) moves = true;
      if (parent === control || scroller || overflowY === 'visible') continue;
      const clip = parent.getBoundingClientRect();
      left = Math.max(left, clip.left);
      top = Math.max(top, clip.top);
      right = Math.min(right, clip.right);
      bottom = Math.min(bottom, clip.bottom);
    }
    if (right > left && bottom > top && (stays || !moves)) taken.push({ left, top, right, bottom, weight: control.matches(FIELDS) && control !== document.activeElement ? 1 : BUTTON_WEIGHT, ...(control.matches(KEEP_CLEAR) ? { clear: true as const } : {}) });
  }
  return taken;
}

/** What the page keeps free at its foot on phones (`--realm-bottom-inset`), in pixels */
function bottomInset(): number {
  const style = getComputedStyle(document.documentElement);
  const inset = getComputedStyle(document.body).getPropertyValue('--realm-bottom-inset').trim();
  const value = Number.parseFloat(inset) || 0;
  return inset.endsWith('rem') ? value * Number.parseFloat(style.fontSize) : value;
}

export interface ToastHost {
  /** Call after a toast came or left: raises the toaster above what opened since and finds its place */
  changed: () => void;
  /** Reads a message and the names of its buttons out */
  say: (texts: readonly string[], urgent: boolean) => void;
}

/** After this pause a message is read out: the toaster may just be moving into or out of a dialog */
const SAY_AFTER = 150;
/** Read by then; the text goes, so nothing finds it a second time */
const SAID_AFTER = 3000;

/**
 * Reads messages out once ([A11Y-4]). The toasts themselves are no live
 * regions: moved into a dialog and back they would be read again. `forget`
 * empties the regions before a move, what still waits is said at the new place.
 */
function announcer(root: HTMLElement) {
  const regions = { status: root.querySelector<HTMLElement>('[data-toast-status]'), alert: root.querySelector<HTMLElement>('[data-toast-alert]') };
  return {
    say: (texts: readonly string[], urgent: boolean) => {
      window.setTimeout(() => {
        const line = document.createElement('p');
        for (const text of texts) {
          const part = document.createElement('span');
          part.textContent = `${text} `;
          line.append(part);
        }
        regions[urgent ? 'alert' : 'status']?.append(line);
        window.setTimeout(() => line.remove(), SAID_AFTER);
      }, SAY_AFTER);
    },
    forget: () => {
      regions.status?.replaceChildren();
      regions.alert?.replaceChildren();
    },
  };
}

/** `list` holds the toasts; `onMove` runs before the toaster leaves its place */
export function followDialogs(root: HTMLElement, list: HTMLElement, onMove: () => void): ToastHost {
  const home = root.parentElement;
  const { say, forget } = announcer(root);
  // Dialogs in the order they opened; the last one is on top
  const open = new Set<HTMLDialogElement>([...document.querySelectorAll('dialog')].filter(isModal));
  if (!home || typeof root.showPopover !== 'function') return { changed: () => undefined, say };

  /** What one can see and what is taken there; the phone's island at the bottom belongs to the page alone */
  const look = (host: HTMLElement) => {
    const area = visibleArea();
    if (host === home) area.bottom -= bottomInset();
    return { area, taken: takenBy(host, root, area, host === home) };
  };

  const place = () => {
    const host = root.parentElement;
    if (!host || list.childElementCount === 0) return;
    const { area, taken } = look(host);
    root.dataset.placed = '';
    const heightAt = (width: number) => {
      root.style.setProperty('--realm-toaster-width', `${width}px`);
      return list.offsetHeight;
    };
    const { left, top, width } = toastPlace(area, host === home ? null : host.getBoundingClientRect(), taken, heightAt);
    root.style.setProperty('--realm-toaster-left', `${left}px`);
    root.style.setProperty('--realm-toaster-top', `${top}px`);
    root.style.setProperty('--realm-toaster-bottom', `${window.innerHeight - top - heightAt(width)}px`);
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
    forget();
    onMove();
    sizes.disconnect();
    target.append(root);
    sizes.observe(target);
    if (target === home) {
      removals.disconnect();
      root.removeAttribute('popover');
      place();
      return;
    }
    removals.observe(document.body, { childList: true, subtree: true });
    root.setAttribute('popover', 'manual');
    root.showPopover();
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
  window.addEventListener(PLACE_TOASTS, place);
  // Scrolled onto a button, a message goes elsewhere; otherwise it stays
  const onScrolled = () => {
    const host = root.parentElement;
    if (host && list.childElementCount > 0 && covered(list.getBoundingClientRect(), look(host).taken) > 0) place();
  };
  document.addEventListener('scrollend', onScrolled, true);
  sizes.observe(home);
  follow();
  place();

  return {
    say,
    changed: () => {
      const host = root.parentElement;
      if (!host) return;
      // A drawer opened in the dialog after the toaster lies above it; showing it again puts it on top
      const others = host !== home && [...host.querySelectorAll('[popover]:popover-open')].some((other) => other !== root);
      if (others && !root.contains(document.activeElement)) {
        root.hidePopover();
        root.showPopover();
      }
      place();
    },
  };
}
