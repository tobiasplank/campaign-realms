/**
 * Behaviour of the campaign menu: the panels of the header
 * (CampaignHeader.astro), the phone's bar and sheet (CampaignMenu.astro), and
 * what both show of the page (current area, waiting items). The markup comes
 * from the server and works as plain links without this script.
 */
import { MENU_COUNT_EVENT } from './campaignEvents';
import { hoverMenus } from './hoverMenus';
import { isObject } from '../validate';
import { MOUSE, WIDE_WORKSPACE } from './media';
import { openModal } from './modal';
import { whenIdle } from './whenIdle';

const listOf = (value: string | undefined): string[] => (value ? value.split(' ') : []);
const detailOf = (event: Event): Record<string, unknown> => (event instanceof CustomEvent && isObject(event.detail) ? event.detail : {});

/** Where the focus goes in a list for an arrow key, Home or End; null for every other key */
export function nextIndex(key: string, at: number, length: number): number | null {
  if (length === 0) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  if (key === 'ArrowDown') return at < 0 ? 0 : (at + 1) % length;
  if (key === 'ArrowUp') return at < 0 ? length - 1 : (at - 1 + length) % length;
  return null;
}

let marking = false;

/** Counts and the mark of the current area, in the header and on the phone alike */
function followPage(): void {
  if (marking) return;
  marking = true;
  const counts = new Map<string, number>();
  for (const item of document.querySelectorAll<HTMLElement>('[data-count-of]')) {
    const areas = listOf(item.dataset.countOf);
    const shown = Number(/\d+/.exec(item.querySelector('[data-count-long]')?.textContent ?? '')?.[0] ?? 0);
    if (areas.length === 1) counts.set(areas[0], shown);
  }
  window.addEventListener(MENU_COUNT_EVENT, (event) => {
    const { area, open } = detailOf(event);
    if (typeof area !== 'string' || typeof open !== 'number') return;
    counts.set(area, open);
    for (const item of document.querySelectorAll<HTMLElement>('[data-count-of]')) {
      const sum = listOf(item.dataset.countOf).reduce((total, name) => total + (counts.get(name) ?? 0), 0);
      const long = item.querySelector('[data-count-long]');
      const short = item.querySelector('[data-count-short]');
      if (long) long.textContent = (item.dataset.countText ?? '{count}').replace('{count}', String(sum));
      if (short) short.textContent = sum > 99 ? '99+' : String(sum);
      item.hidden = sum === 0;
    }
  });
}

/** What the header gives up when its contents no longer fit, in this order */
const TIGHT_STEPS = ['clock', 'name', 'live', 'account', 'dense', 'time'] as const;

/** Clock, fight, picture and counts come and go: the header gives up words before it lets anything overlap */
function fitHeader(head: HTMLElement): void {
  const now = head.querySelector<HTMLElement>('[data-head-now]');
  if (!now) return;
  const wide = window.matchMedia(WIDE_WORKSPACE);
  /** How many pixels are missing; 0 or less when everything stands in one line */
  const missing = () => {
    const gap = parseFloat(getComputedStyle(now).columnGap) || 0;
    return [...now.children].reduce((sum, item) => sum + item.getBoundingClientRect().width + gap, -gap) - now.clientWidth;
  };
  /** Grows to the right as far as there is room; the left edge stays that of the page */
  const grows = () => {
    head.style.setProperty('--realm-head-grow', '0px');
    const short = missing();
    if (short <= 0) return true;
    head.style.setProperty('--realm-head-grow', `${Math.ceil(short + 1)}px`);
    return missing() <= 0;
  };
  const fit = () => {
    head.removeAttribute('data-tight');
    head.style.removeProperty('--realm-head-grow');
    if (!wide.matches) return;
    for (let step = 1; !grows() && step <= TIGHT_STEPS.length; step++) head.setAttribute('data-tight', TIGHT_STEPS.slice(0, step).join(' '));
  };
  // The same contents always give the same steps, so its own changes settle at once
  const watch = new ResizeObserver(fit);
  for (const item of [head, ...head.children, ...now.children]) watch.observe(item);
}

/** The panels of the header: one open at a time, with a mouse already when it rests on them; a click beside, Escape and leaving with the keyboard close them */
export function startCampaignHeader(): void {
  const head = document.querySelector<HTMLElement>('[data-campaign-head]');
  if (!head) return;
  followPage();
  fitHeader(head);
  const toggles = [...head.querySelectorAll<HTMLButtonElement>('[data-menu-toggle]')];
  const panelOf = (toggle: HTMLButtonElement) => document.getElementById(toggle.getAttribute('aria-controls') ?? '');
  const opened = () => toggles.find((toggle) => toggle.getAttribute('aria-expanded') === 'true');
  const close = () => {
    const toggle = opened();
    const panel = toggle && panelOf(toggle);
    toggle?.setAttribute('aria-expanded', 'false');
    if (panel) panel.hidden = true;
    return toggle;
  };
  const open = (toggle: HTMLButtonElement) => {
    close();
    const panel = panelOf(toggle);
    if (!panel) return;
    toggle.setAttribute('aria-expanded', 'true');
    panel.hidden = false;
  };
  const entries = (toggle: HTMLButtonElement) => [...(panelOf(toggle)?.querySelectorAll<HTMLElement>('a, button') ?? [])];
  const mouse = window.matchMedia(MOUSE);
  const hover = hoverMenus<HTMLButtonElement>({
    opened,
    open,
    close,
    // The notifications and the assistant's menu lie in the same place
    mayOpen: () => !head.querySelector('[aria-expanded="true"]:is([aria-controls], [aria-haspopup]):not([data-menu-toggle])'),
    holds: (toggle) => panelOf(toggle)?.contains(document.activeElement) ?? false,
  });
  for (const toggle of toggles) {
    // Enter and the space bar click without a count
    toggle.addEventListener('click', ({ detail }) => hover.click(toggle, detail === 0));
    // The place holds the button and its panel; with a pressed button the mouse drags something over it
    toggle.parentElement?.addEventListener('pointerenter', ({ pointerType, buttons }) => {
      if (pointerType === 'mouse' && buttons === 0 && mouse.matches) hover.enter(toggle);
    });
    toggle.parentElement?.addEventListener('pointerleave', () => hover.leave(toggle));
    toggle.parentElement?.addEventListener('keydown', (event) => {
      const all = entries(toggle);
      const at = all.findIndex((entry) => entry === document.activeElement);
      const next = nextIndex(event.key, at, all.length);
      // On the button itself only the arrow down leads into the panel
      if (next === null || (at < 0 && event.key !== 'ArrowDown')) return;
      event.preventDefault();
      hover.keep();
      if (toggle !== opened()) open(toggle);
      all[next].focus();
    });
    toggle.parentElement?.addEventListener('focusout', ({ relatedTarget }) => {
      if (toggle === opened() && relatedTarget instanceof Node && !toggle.parentElement?.contains(relatedTarget)) close();
    });
    panelOf(toggle)?.addEventListener('click', (event) => {
      const entry = event.target instanceof Element && event.target.closest('a, button');
      if (!entry) return;
      const closed = close();
      // A dialog gives the focus back to what had it, and the entry is hidden by then
      if (entry instanceof HTMLButtonElement && entry.type === 'button') closed?.focus();
    });
  }
  document.addEventListener('pointerdown', (event) => {
    const toggle = opened();
    if (toggle && event.target instanceof Node && !toggle.parentElement?.contains(event.target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    hover.rest();
    // A menu the mouse opened never had the focus: who types goes on typing
    const now = opened();
    const isUsed = !hover.isByMouse() || (now && panelOf(now)?.contains(document.activeElement));
    close();
    if (isUsed) now?.focus();
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) close();
  });

  // Upon a painting the header has no ground of its own until something scrolls under it
  const stage = document.querySelector<HTMLElement>('[data-workspace-main]');
  stage?.addEventListener(
    'scroll',
    ({ target }) => {
      if (!(target instanceof HTMLElement) || (target !== stage && target.parentElement !== stage)) return;
      head.toggleAttribute('data-scrolled', target.scrollTop > 8);
    },
    { capture: true, passive: true },
  );
}

/** The phone's bar and the sheet its menu button opens */
export function startPhoneMenu(): void {
  const sheet = document.getElementById('campaign-menu');
  const quick = document.getElementById('realm-foot-quick');
  if (!(sheet instanceof HTMLDialogElement) || !quick) return;
  followPage();
  const title = document.getElementById('campaign-menu-title');
  const show = (view: 'areas' | 'account') => {
    sheet.dataset.view = view;
    sheet.querySelector('[data-menu-body]')?.scrollTo(0, 0);
  };
  document.querySelector('[data-menu-open]')?.addEventListener('click', () => {
    show('areas');
    openModal(sheet);
  });
  for (const close of sheet.querySelectorAll('[data-menu-close]')) close.addEventListener('click', () => sheet.close());
  sheet.querySelector('[data-menu-account]')?.addEventListener('click', () => {
    show('account');
    title?.focus();
  });
  sheet.querySelector('[data-menu-back]')?.addEventListener('click', () => {
    show('areas');
    sheet.querySelector<HTMLElement>('[data-menu-account]')?.focus();
  });
  const folds = [...sheet.querySelectorAll<HTMLButtonElement>('[data-menu-fold]')];
  const unfold = (fold: HTMLButtonElement, open: boolean) => {
    fold.setAttribute('aria-expanded', String(open));
    const list = document.getElementById(fold.getAttribute('aria-controls') ?? '');
    if (list) list.hidden = !open;
  };
  for (const fold of folds) {
    fold.addEventListener('click', () => {
      const open = fold.getAttribute('aria-expanded') !== 'true';
      for (const other of folds) unfold(other, other === fold && open);
    });
  }
  sheet.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    // Beside the sheet, or something that opens a dialog of its own
    if (event.target === sheet || event.target.closest('[data-open-campaign-invites], [data-open-feedback], [data-open-whats-new]')) sheet.close();
  });
  window.matchMedia(WIDE_WORKSPACE).addEventListener('change', () => sheet.close());
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) sheet.close();
  });
  // Counts which areas are opened, for the order of the next visit
  whenIdle(() => {
    import('../campaign/menuUse').then(({ watchMenu }) => watchMenu(quick)).catch((err: unknown) => console.error('[menu] Loading the counter failed:', err instanceof Error ? err.name : 'unknown'));
  });
}
