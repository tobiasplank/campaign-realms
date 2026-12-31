/**
 * Menus that open under the mouse, as in the header of the campaign pages
 * (campaignMenu.ts). It decides only when: a short wait before the first one,
 * so that passing by opens nothing, at once from one to its neighbour, and a
 * moment to get from the button into the panel. A click keeps a menu open
 * when the mouse leaves for nothing; a neighbour takes its place all the same.
 * One the keyboard opened, or has its focus in, stays until it is closed.
 * Touch and keyboard never come through here.
 */

/** Before the first menu opens */
export const HOVER_OPEN_MS = 100;
/** After the mouse has left a menu */
export const HOVER_CLOSE_MS = 250;

interface Menus<T> {
  opened: () => T | undefined;
  open: (menu: T) => void;
  close: () => void;
  /** False while something else in the same place is open */
  mayOpen: () => boolean;
  /** The keyboard's focus is in its panel, so it can't vanish */
  holds: (menu: T) => boolean;
}

export function hoverMenus<T>({ opened, open, close, mayOpen, holds }: Menus<T>) {
  /** The menu the mouse opened: it closes when the mouse leaves */
  let byMouse: T | undefined;
  /** The menu a click of the mouse keeps open, until the mouse rests on a neighbour */
  let clicked: T | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const rest = () => clearTimeout(timer);
  const isByMouse = () => byMouse !== undefined && byMouse === opened();
  const show = (menu: T) => {
    if (!mayOpen()) return;
    open(menu);
    byMouse = menu;
    clicked = undefined;
  };
  return {
    isByMouse,
    /** Forgets what the mouse was about to do */
    rest,
    /** The keyboard uses the open menu: from now on it stays */
    keep: () => {
      rest();
      byMouse = undefined;
      clicked = undefined;
    },
    enter: (menu: T) => {
      rest();
      const now = opened();
      if (now === menu) return;
      if (now === undefined) timer = setTimeout(() => show(menu), HOVER_OPEN_MS);
      else if ((isByMouse() || now === clicked) && !holds(now)) show(menu);
    },
    leave: (menu: T) => {
      rest();
      if (opened() !== menu || !isByMouse()) return;
      timer = setTimeout(() => {
        if (opened() === menu && isByMouse() && !holds(menu)) close();
      }, HOVER_CLOSE_MS);
    },
    /** The first click on a menu the mouse opened keeps it, so a click right after it opened never closes it */
    click: (menu: T, withKeyboard = false) => {
      rest();
      const keeps = opened() !== menu || isByMouse();
      byMouse = undefined;
      clicked = keeps && !withKeyboard ? menu : undefined;
      if (!keeps) close();
      else if (opened() !== menu) open(menu);
    },
  };
}
