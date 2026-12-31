/**
 * What the toaster (toast.ts) needs beside showing messages ([UI-3]), loaded
 * after the page. It keeps them in reach while modal dialogs are open: such a
 * dialog covers and disables everything outside it, whatever its z-index, so
 * the toaster moves into the topmost one, as a popover above it, and back to
 * the page before the dialog's content is gone. It finds the place where they
 * cover no button (`toastPlace`), and it reads them out.
 */
import { PLACE_TOASTS } from './toast';
import { covered, isBar, stacks, toastPlace, type Box, type Taken } from './toastPlace';

const FIELDS = 'input, select, textarea, [role="combobox"], [contenteditable="true"]';
/** Something a message must not lie over at all, also while it still fades in (the card with a roll) */
const KEEP_CLEAR = '[data-keep-clear]';
const CONTROLS = `button, a[href], [role="button"], ${KEEP_CLEAR}, ${FIELDS}`;
/** A covered button, or the field one types in, costs more than another field, which can be scrolled away from under the message */
const BUTTON_WEIGHT = 10;
/** The bars of a page: rather over anything else */
const BAR_WEIGHT = 1000;
/** The top of a campaign's pages: a bar too, though it is not fixed */
const HEAD = '[data-campaign-head]';
/** A bar that makes room while someone reads on comes back to its place, under a message too */
const AWAY = '[data-away="true"]';
/** What brings a bar or takes it away while a message stands */
const BAR_CHANGES = ['data-away', 'data-ready', 'hidden'];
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
 * Its bars count as a whole, also those that make room right now.
 */
function takenBy(host: HTMLElement, root: HTMLElement, area: Box, page: boolean): Taken[] {
  const taken: Taken[] = [];
  const bars = new Set<HTMLElement>();
  for (const control of host.querySelectorAll<HTMLElement>(CONTROLS)) {
    let { left, top, right, bottom } = control.getBoundingClientRect();
    if (right <= area.left || left >= area.right || bottom <= area.top || top >= area.bottom) continue;
    if (root.contains(control) || (!control.matches(KEEP_CLEAR) && !(page && control.closest(AWAY)) && control.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) === false)) continue;
    // Stays where it is when the page scrolls, or nothing more scrolls
    let stays = !page;
    let moves = false;
    let fixed: HTMLElement | null = null;
    let bar = page ? control.closest<HTMLElement>(HEAD) : null;
    for (let parent: HTMLElement | null = control; parent && (page || host.contains(parent)); parent = parent.parentElement) {
      const { overflowY, position } = getComputedStyle(parent);
      if ((position === 'fixed' || position === 'sticky') && !moves) {
        stays = true;
        // Innermost first: what runs lies at the foot of the window, though it stands in the head
        if (page && !fixed && isBar(parent.getBoundingClientRect(), area)) bar = fixed = parent;
      }
      const scroller = parent === document.documentElement;
      if ((scroller || overflowY === 'auto' || overflowY === 'scroll') && parent.scrollHeight - parent.clientHeight - parent.scrollTop > STILL) moves = true;
      if (parent === control || scroller || overflowY === 'visible') continue;
      const clip = parent.getBoundingClientRect();
      left = Math.max(left, clip.left);
      top = Math.max(top, clip.top);
      right = Math.min(right, clip.right);
      bottom = Math.min(bottom, clip.bottom);
    }
    if (bar) {
      bars.add(bar);
      continue;
    }
    if (right > left && bottom > top && (stays || !moves)) taken.push({ left, top, right, bottom, weight: control.matches(FIELDS) && control !== document.activeElement ? 1 : BUTTON_WEIGHT, ...(control.matches(KEEP_CLEAR) ? { clear: true as const } : {}) });
  }
  for (const bar of bars) {
    const { left, top, right, bottom } = bar.getBoundingClientRect();
    // Away it also stands a little lower
    const lower = new DOMMatrix(getComputedStyle(bar).transform).m42;
    taken.push({ left, top: top - Math.max(0, lower), right, bottom, weight: BAR_WEIGHT, clear: true });
  }
  return taken;
}

/** Puts the buttons of each message beside its text or below it, by the room there is */
function arrange(list: HTMLElement): void {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  for (const toast of list.children) {
    const text = toast.querySelector<HTMLElement>('[data-alert-message]');
    if (!text) continue;
    toast.removeAttribute('data-stacked');
    toast.toggleAttribute('data-stacked', stacks(Math.round(text.offsetHeight / Number.parseFloat(getComputedStyle(text).lineHeight)), text.offsetWidth / rem));
  }
}

export interface ToastHost {
  /** Call after a toast came or left: raises the toaster above what opened since and finds its place */
  changed: () => void;
  /** Reads a message and the names of its buttons out */
  say: (texts: readonly string[], urgent: boolean) => void;
}

/** Between the page's last line and a message */
const ROOM_GAP = 24;
/** What scrolls on a page of the campaign */
const PAGE = '[data-workspace-main] > .overflow-y-auto';
/** Changes of the page are looked at together after this pause */
const BARS_AFTER = 200;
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

  /** What one can see and what is taken there */
  const look = (host: HTMLElement) => {
    const area = visibleArea();
    return { area, taken: takenBy(host, root, area, host === home) };
  };

  const place = () => {
    const host = root.parentElement;
    if (!host || list.childElementCount === 0) return watchBars();
    const { area, taken } = look(host);
    root.dataset.placed = '';
    const heightAt = (width: number) => {
      root.style.setProperty('--realm-toaster-width', `${width}px`);
      arrange(list);
      return list.offsetHeight;
    };
    const dialog = host === home ? null : host.getBoundingClientRect();
    const toasts = [...list.children].filter((toast) => toast instanceof HTMLElement);
    for (const toast of toasts) delete toast.dataset.waiting;
    let found = toastPlace(area, dialog, taken, heightAt);
    // No room for all above the bars: older ones wait until others are gone, first those that don't run out meanwhile
    const bars = dialog ? [] : taken.filter(({ clear }) => clear);
    const older = toasts.slice(0, -1).filter((toast) => !toast.dataset.leaving && !toast.contains(document.activeElement));
    for (const toast of [...older.filter(({ dataset }) => dataset.lasting !== undefined), ...older.filter(({ dataset }) => dataset.lasting === undefined)]) {
      const height = heightAt(found.width);
      if (covered({ left: found.left, top: found.top, right: found.left + found.width, bottom: found.top + height }, bars) === 0) break;
      toast.dataset.waiting = '';
      found = toastPlace(area, dialog, taken, heightAt);
    }
    const { left, top, width } = found;
    root.style.setProperty('--realm-toaster-left', `${left}px`);
    root.style.setProperty('--realm-toaster-top', `${top}px`);
    root.style.setProperty('--realm-toaster-bottom', `${window.innerHeight - top - heightAt(width)}px`);
    watchBars();
  };

  // Over a button now, a message goes elsewhere; otherwise it stays. One that waits may have room by now
  const makeWay = () => {
    const host = root.parentElement;
    watchBars();
    if (host && list.childElementCount > 0 && (list.querySelector('[data-waiting]') || covered(list.getBoundingClientRect(), look(host).taken) > 0)) place();
  };

  // A bar may come while a message stands (a fight begins, something is put in the cart)
  let due: number | undefined;
  const barChanges = new MutationObserver(() => {
    due ??= window.setTimeout(() => {
      due = undefined;
      makeWay();
    }, BARS_AFTER);
  });
  let watching = false;
  /** Whether the page is longer than its window without the room a message has there */
  function scrollsAnyway(): boolean {
    const page = document.querySelector(PAGE);
    if (!page) return false;
    const given = Number.parseFloat(getComputedStyle(page).getPropertyValue('--realm-toast-end')) || 0;
    return page.scrollHeight - page.clientHeight - given > 1;
  }

  /** Only while a message stands. One that stays also gets room at the page's end, so that the last lines scroll free of it (campaign-head.css);
      wide windows give it only on pages that scroll anyway: on a short one it would bring the scroll bar, and the page would jump aside */
  function watchBars() {
    const stays = root.parentElement === home && list.querySelector('[data-lasting]:not([data-leaving], [data-waiting])');
    const room = stays ? `${list.offsetHeight + ROOM_GAP}px` : '';
    document.body.style.setProperty('--realm-toast-room', room);
    document.body.style.setProperty('--realm-toast-room-long', room && scrollsAnyway() ? room : '');
    if (watching === list.childElementCount > 0) return;
    watching = !watching;
    if (watching) barChanges.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: BAR_CHANGES });
    else barChanges.disconnect();
  }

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
  document.addEventListener('scrollend', makeWay, true);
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
