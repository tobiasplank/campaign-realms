/**
 * The list behind every select field (SelectField.tsx, SelectField.astro):
 * the browser's own can't follow the theme. The focus stays on the button,
 * which names the marked entry for screen readers; the list lies in a popover
 * beside it, so no card, dialog or bar cuts it off. On phones it comes up from
 * the bottom, where the thumb is, and a swipe down leaves the value as it was;
 * elsewhere `menuPlace` finds its place. Long lists have a search field, which
 * never takes the focus by itself: on phones the keyboard would cover the list.
 */
import styles from '../../styles/select-list.late.css?url';
import { loadStyles } from './lateStyles';
import { menuPlace, outOfSight } from './menuPlace';
import { searchable } from './searchable';
import { stepTo, typedEntry } from './selectKeys';
import { sheetSwipe } from './sheetSwipe';

interface Option {
  value: string;
  label: string;
}

interface Choices {
  /** The name of the field, written above the list on phones */
  label: string;
  options: readonly Option[];
  value: string;
  words: { search: string; none: string; close: string };
}

export interface SelectList {
  /** Call when the choices may have changed: an open list shows them */
  refresh: () => void;
  destroy: () => void;
}

/** Narrow or low: no room beside the field */
const SHEET = '(max-width: 639.98px), (max-height: 30rem)';
/** From so many entries on the list can be searched */
export const SEARCH_FROM = 12;
/** Between a sheet and the top of what one sees */
const SHEET_TOP = 32;
/** Letters typed after this pause begin a new word */
const WORD_ENDS = 700;

let styled = false;
let styling: Promise<void> | null = null;
/** Brings the look of the list, once for all fields of the page; without it the list still opens */
const bringStyles = (): Promise<void> =>
  (styling ??= loadStyles(styles).then(
    () => void (styled = true),
    (err: unknown) => {
      console.error('[select] Loading the look of the list failed:', err);
      styled = true;
    },
  ));

/** Like the browser's own field, a value that is not among the choices shows the first one */
export const chosenIndex = ({ options, value }: Pick<Choices, 'options' | 'value'>): number =>
  Math.max(0, options.findIndex((option) => option.value === value));

/** `button` has the role combobox, an id, and a parent of its own that takes the list */
export function selectList(button: HTMLButtonElement, read: () => Choices, choose: (value: string) => void): SelectList {
  let layer: HTMLElement | null = null;
  let panel: HTMLElement;
  let list: HTMLElement;
  let search: HTMLInputElement | null;
  let shown: Choices;
  /** The entries that match the search */
  let hits: readonly Option[] = [];
  let marked = 0;
  let word = '';
  let typedAt = 0;

  /** `block`: where the entry comes to stand, null where it already lies under the mouse */
  const mark = (index: number, block: ScrollLogicalPosition | null = 'nearest') => {
    list.children[marked]?.removeAttribute('data-marked');
    marked = index;
    const entry = list.children[index];
    for (const field of [button, search]) {
      if (entry && hits.length > 0) field?.setAttribute('aria-activedescendant', entry.id);
      else field?.removeAttribute('aria-activedescendant');
    }
    if (!entry || hits.length === 0) return;
    entry.setAttribute('data-marked', '');
    if (block) entry.scrollIntoView({ block, behavior: 'instant' });
  };

  const fill = () => {
    shown = read();
    const chosen = shown.options[chosenIndex(shown)];
    const wanted = searchable(search?.value.trim() ?? '');
    hits = wanted ? shown.options.filter(({ label }) => searchable(label).includes(wanted)) : shown.options;
    if (hits.length === 0 && wanted) {
      const none = document.createElement('li');
      none.className = 'realm-select-list__none';
      none.textContent = shown.words.none;
      list.replaceChildren(none);
      return;
    }
    const icons = [...(button.parentElement?.querySelectorAll<HTMLElement>('[data-option-icons] > *') ?? [])];
    list.replaceChildren(
      ...hits.map((option, index) => {
        const entry = document.createElement('li');
        entry.id = `${button.id}-${index}`;
        entry.className = 'realm-select-list__entry';
        entry.role = 'option';
        entry.ariaSelected = String(option === chosen);
        const text = document.createElement('span');
        text.textContent = option.label;
        if (option === chosen) text.className = 'realm-chosen';
        const icon = icons.find(({ dataset }) => dataset.value === option.value)?.cloneNode(true);
        entry.append(...(icon ? [icon] : []), text);
        return entry;
      }),
    );
  };

  const place = () => {
    if (!layer) return;
    const sheet = window.matchMedia(SHEET).matches;
    layer.toggleAttribute('data-sheet', sheet);
    panel.removeAttribute('style');
    if (sheet) {
      // The phone's keyboard covers the bottom of the window: the sheet stands above it
      const view = window.visualViewport;
      const seen = view?.height ?? window.innerHeight;
      if (view) panel.style.bottom = `${Math.max(0, window.innerHeight - view.offsetTop - seen)}px`;
      panel.style.maxHeight = `min(75dvh, 36rem, ${seen - SHEET_TOP}px)`;
      return;
    }
    const field = button.getBoundingClientRect();
    panel.style.minWidth = `${field.width}px`;
    const { left, top, maxHeight } = menuPlace(field, { width: panel.offsetWidth, height: panel.offsetHeight }, { width: document.documentElement.clientWidth, height: window.innerHeight }, 'left');
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
    panel.style.maxHeight = `${Math.min(maxHeight, panel.offsetHeight)}px`;
  };

  const onScroll = (event: Event) => {
    if (event.target === list) return;
    // A sheet doesn't stand beside the field, and browsers scroll when its search gets the focus
    if (!layer?.hasAttribute('data-sheet') && outOfSight(button.getBoundingClientRect(), [{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }])) close();
    else place();
  };

  function close() {
    const open = layer;
    if (!open) return;
    layer = null;
    window.removeEventListener('resize', place);
    for (const change of ['resize', 'scroll']) window.visualViewport?.removeEventListener(change, place);
    document.removeEventListener('scroll', onScroll, true);
    button.setAttribute('aria-expanded', 'false');
    button.removeAttribute('aria-activedescendant');
    if (open.contains(document.activeElement)) button.focus({ preventScroll: true });
    open.remove();
  }

  const take = (index: number) => {
    const option = hits[index];
    const before = shown.options[chosenIndex(shown)];
    close();
    button.focus({ preventScroll: true });
    if (option && (option !== before || option.value !== shown.value)) choose(option.value);
  };

  /** The app's search field (SearchField.tsx) without its clear button, which would only take room here */
  const searchField = () => {
    const box = document.createElement('div');
    box.className = 'realm-search realm-select-list__search';
    box.dataset.sheetHead = '';
    const icon = button.parentElement?.querySelector('.realm-search__icon')?.cloneNode(true);
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'realm-input realm-search__input';
    input.placeholder = input.ariaLabel = shown.words.search;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.role = 'combobox';
    input.ariaExpanded = 'true';
    input.ariaAutoComplete = 'list';
    input.setAttribute('aria-controls', list.id);
    input.addEventListener('input', () => {
      fill();
      mark(input.value ? 0 : chosenIndex(shown), 'nearest');
    });
    input.addEventListener('keydown', onKeyDown);
    input.addEventListener('blur', onBlur);
    if (icon) box.append(icon);
    box.append(input);
    return input;
  };

  const open = () => {
    if (layer || button.disabled || !button.isConnected) return;
    if (!styled) return void bringStyles().then(open);
    layer = document.createElement('div');
    layer.className = 'realm-select-list';
    // Closes by itself with the back gesture of a phone
    layer.popover = 'auto';
    panel = document.createElement('div');
    panel.className = 'realm-listbox realm-select-list__panel';
    shown = read();
    const grip = document.createElement('button');
    grip.type = 'button';
    grip.className = 'realm-sheet-grip';
    grip.dataset.sheetHead = '';
    grip.ariaLabel = shown.words.close;
    grip.addEventListener('click', close);
    const heading = document.createElement('p');
    heading.className = 'realm-select-list__heading';
    heading.dataset.sheetHead = '';
    heading.ariaHidden = 'true';
    heading.textContent = shown.label;
    list = document.createElement('ul');
    list.id = `${button.id}-list`;
    list.role = 'listbox';
    list.className = 'realm-select-list__entries';
    list.ariaLabel = shown.label;
    panel.append(grip, heading);
    search = shown.options.length >= SEARCH_FROM ? searchField() : null;
    if (search?.parentElement) panel.append(search.parentElement);
    fill();
    panel.append(list);
    layer.append(panel);
    sheetSwipe(panel, close);

    // The focus stays on the field, and what lies around it hears nothing of the list
    layer.addEventListener('mousedown', (event) => {
      if (event.target !== search) event.preventDefault();
    });
    layer.addEventListener('click', (event) => {
      event.stopPropagation();
      if (!(event.target instanceof Element)) return;
      const entry = event.target.closest('[role="option"]');
      if (entry) take([...list.children].indexOf(entry));
      else if (!panel.contains(event.target)) close();
    });
    list.addEventListener('mousemove', (event) => {
      const entry = event.target instanceof Element ? event.target.closest('[role="option"]') : null;
      if (!entry || entry.hasAttribute('data-marked')) return;
      mark([...list.children].indexOf(entry), null);
    });
    layer.addEventListener('beforetoggle', (event) => {
      if (event.newState === 'closed') close();
    });

    button.after(layer);
    button.setAttribute('aria-expanded', 'true');
    button.focus({ preventScroll: true });
    layer.showPopover?.();
    place();
    mark(chosenIndex(shown), 'center');
    window.addEventListener('resize', place);
    for (const change of ['resize', 'scroll']) window.visualViewport?.addEventListener(change, place);
    document.addEventListener('scroll', onScroll, true);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { key, altKey } = event;
    const typing = event.currentTarget === search;
    if (event.ctrlKey || event.metaKey || event.isComposing) return;
    if (key === 'Tab') {
      if (layer) take(marked);
      return;
    }
    const now = Date.now();
    const goesOn = word !== '' && now - typedAt < WORD_ENDS;
    const letter = !typing && key.length === 1 && !altKey && (key !== ' ' || goesOn);
    const enters = key === 'Enter' || (!typing && key === ' ' && !letter);
    // In the search field these two lead to the ends of its text
    const moves = !(typing && (key === 'Home' || key === 'End')) && stepTo(key, marked, hits.length) !== null;
    if (!letter && !enters && !moves && !(key === 'Escape' && layer)) return;
    // Neither the page's shortcuts nor a dialog around the field hear these keys
    event.preventDefault();
    event.stopPropagation();
    if (key === 'Escape') return close();
    if (enters) {
      // Held down, Enter would open and choose again and again
      if (event.repeat || (layer && search?.value && hits.length === 0)) return;
      return layer ? take(marked) : open();
    }
    const wasOpen = layer !== null;
    if (!wasOpen) open();
    if (!layer || hits.length === 0) return;
    if (letter) {
      word = goesOn ? word + key : key;
      typedAt = now;
      const found = typedEntry(hits.map((option) => option.label), marked, word);
      if (found >= 0) mark(found);
    } else if (altKey) {
      if (wasOpen) take(marked);
    } else if (wasOpen || key === 'Home' || key === 'End') {
      mark(stepTo(key, marked, hits.length) ?? marked);
    }
  };
  // Firefox clicks a button when Space is let go, whatever happened to the key before
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === ' ') event.preventDefault();
  };
  const onClick = () => (layer ? close() : open());
  const onBlur = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && event.relatedTarget !== button && !layer?.contains(event.relatedTarget)) close();
  };
  // A click on the name goes to the field and leaves the list closed
  const name = button.labels[0];
  const onName = (event: Event) => {
    event.preventDefault();
    button.focus();
  };

  void bringStyles();
  button.addEventListener('keydown', onKeyDown);
  button.addEventListener('keyup', onKeyUp);
  button.addEventListener('click', onClick);
  button.addEventListener('blur', onBlur);
  name?.addEventListener('click', onName);

  return {
    refresh: () => {
      if (!layer) return;
      if (button.disabled) return close();
      const now = read();
      const same = now.value === shown.value && now.options.length === shown.options.length && now.options.every(({ value, label }, index) => value === shown.options[index].value && label === shown.options[index].label);
      if (same) return;
      const value = hits[marked]?.value;
      const at = list.scrollTop;
      fill();
      place();
      list.scrollTop = at;
      mark(Math.max(0, hits.findIndex((option) => option.value === value)));
    },
    destroy: () => {
      close();
      button.removeEventListener('keydown', onKeyDown);
      button.removeEventListener('keyup', onKeyUp);
      button.removeEventListener('click', onClick);
      button.removeEventListener('blur', onBlur);
      name?.removeEventListener('click', onName);
    },
  };
}
