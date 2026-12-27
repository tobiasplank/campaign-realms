/**
 * ActionMenu: the three-dot menu of a row or card (React islands).
 * A button opens a list of actions; Escape, a click outside or choosing an
 * action closes it. Arrow keys move between the actions. The list is a popover,
 * so it lies above everything on the page and no card or dialog cuts it off;
 * where it goes says `menuPlace` (src/lib/ui/menuPlace.ts).
 */
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { isHeldEnter } from '../../lib/ui/heldKey';
import { menuPlace, outOfSight } from '../../lib/ui/menuPlace';
import Icon, { type IconName } from './Icon';

export interface ActionMenuItem {
  /** Stable key; also the default for `label` lookups in tests */
  id: string;
  label: string;
  icon?: IconName;
  tone?: 'default' | 'danger';
  disabled?: boolean;
  /** A link instead of an action */
  href?: string;
  onSelect?: () => void;
  /** Marks the current choice of a picker menu (a check after the label) */
  selected?: boolean;
  /** A short second line under the label (what the choice changes) */
  hint?: string;
  /** Color class of the icon, e.g. the crowns */
  iconClassName?: string;
  /** A line above this entry starts a new group */
  separated?: boolean;
  /** Plain sentence below this entry, e.g. why a choice is missing */
  note?: string;
}

interface ActionMenuProps {
  /** Accessible name of the trigger, e.g. "Actions for Bram" */
  label: string;
  items: ActionMenuItem[];
  align?: 'left' | 'right';
  /** Shown instead of the menu while an action runs */
  busy?: boolean;
  /**
   * Own trigger look, e.g. the arrow half of a split button (default: three dots).
   * `text`: a visible label before the icon (a dropdown such as a currency picker), `leading`: a symbol before the text
   */
  trigger?: { icon: IconName; className: string; text?: string; leading?: IconName };
  /** Small title above the entries */
  heading?: string;
  disabled?: boolean;
  /** Unfolds in the flow of the page instead of above it (papers draw their own place for it) */
  inline?: boolean;
}

/** What scrolls around a button; a window of its own (a dialog, a fixed panel) ends the way up */
function scrollAreas(button: HTMLElement): HTMLElement[] {
  const areas: HTMLElement[] = [];
  for (let area = button.parentElement; area; area = area.parentElement) {
    const { overflowX, overflowY, position } = getComputedStyle(area);
    if (/auto|scroll/.test(overflowX + overflowY)) areas.push(area);
    if (position === 'fixed') break;
  }
  return areas;
}

export default function ActionMenu({ label, items, align = 'right', busy = false, trigger, heading, disabled = false, inline = false }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    const menu = list.current;
    if (!open || inline || !root.current || !menu) return;
    const button = root.current;
    const areas = scrollAreas(button);
    const place = () => {
      const trigger = button.getBoundingClientRect();
      menu.style.maxHeight = '';
      const { left, top, maxHeight } = menuPlace(trigger, { width: menu.offsetWidth, height: menu.offsetHeight }, { width: document.documentElement.clientWidth, height: window.innerHeight }, align);
      menu.style.left = `${left}px`;
      menu.style.top = `${top}px`;
      menu.style.maxHeight = `${maxHeight}px`;
    };
    const onScroll = (event: Event) => {
      if (event.target === menu) return;
      // Scrolled away with its row: the menu would point at nothing
      const view = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      if (outOfSight(button.getBoundingClientRect(), [view, ...areas.map((area) => area.getBoundingClientRect())])) setOpen(false);
      else place();
    };
    // Browsers without popovers show it in its place, above what lies next to it (z-index)
    menu.showPopover?.();
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open, align, inline]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    if (inline) list.current?.scrollIntoView({ block: 'nearest' });
    // Focus the first action so keyboard users can move on directly
    list.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: !inline });
    return () => document.removeEventListener('mousedown', close);
  }, [open, inline]);

  const move = (step: number) => {
    const entries = [...(list.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])];
    if (entries.length === 0) return;
    const index = entries.indexOf(document.activeElement as HTMLElement);
    entries[(index + step + entries.length) % entries.length].focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (isHeldEnter(event)) {
      // The press that opened the menu or chose an entry, still held: it clicks once
      event.preventDefault();
    } else if (event.key === 'Escape' && open) {
      // Inside a dialog Escape closes the menu first, not the dialog
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      root.current?.querySelector<HTMLElement>('button')?.focus();
    } else if (event.key === 'Tab' && open) {
      // Tab goes on from the button, before or after it, and leaves no open menu behind
      root.current?.querySelector<HTMLElement>('button')?.focus();
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      move(-1);
    }
  };

  if (items.length === 0) return null;
  const itemClass = (item: ActionMenuItem) =>
    `realm-action-menu__item ${item.tone === 'danger' ? 'realm-action-menu__item--danger' : ''} ${item.disabled ? 'opacity-50 cursor-not-allowed' : ''}`;

  return (
    // eslint-disable-next-line jsx-a11y-x/no-static-element-interactions -- arrow keys and Escape for the menu items, which are real buttons
    <div ref={root} className="relative inline-flex" onKeyDown={onKeyDown}>
      <button
        type="button"
        className={trigger?.className ?? 'realm-action-menu__trigger'}
        aria-label={trigger?.text ? undefined : label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={busy || disabled}
        onClick={() => setOpen(!open)}
      >
        {trigger?.text && (
          <>
            <span className="sr-only">{label}: </span>
            {trigger.leading && <Icon name={trigger.leading} />}
            <span>{trigger.text}</span>
          </>
        )}
        <Icon name={busy ? 'loader' : (trigger?.icon ?? 'more')} className={busy ? 'animate-spin' : undefined} />
      </button>
      {open && (
        <div ref={list} id={menuId} role="menu" aria-label={label} popover={inline ? undefined : 'manual'} className={`realm-action-menu ${heading ? 'realm-action-menu--wide' : ''}`}>
          {heading && <p className="px-3 pb-1 pt-1.5 text-2xs font-semibold text-fg-muted">{heading}</p>}
          {items.map((item) => (
            <Fragment key={item.id}>
              {item.separated && <hr className="mx-1 my-1.5 border-line-subtle" />}
              {item.href && !item.disabled ? (
                <a role="menuitem" href={item.href} className={itemClass(item)} onClick={() => setOpen(false)}>
                  {item.icon && <Icon name={item.icon} className="opacity-80" />}
                  <span>{item.label}</span>
                </a>
              ) : (
                <button
                  type="button"
                  role={item.selected !== undefined ? 'menuitemradio' : 'menuitem'}
                  aria-checked={item.selected}
                  aria-disabled={item.disabled || undefined}
                  className={itemClass(item)}
                  onClick={() => {
                    if (item.disabled) return;
                    setOpen(false);
                    // The entry is gone in a moment: what it opens gives the focus back to the button
                    root.current?.querySelector<HTMLElement>('button')?.focus();
                    item.onSelect?.();
                  }}
                >
                  {item.icon && <Icon name={item.icon} className={item.iconClassName ?? 'opacity-80'} />}
                  {item.hint ? (
                    <span className="flex min-w-0 flex-col items-start text-left">
                      <span>{item.label}</span>
                      <span className="text-2xs text-fg-muted">{item.hint}</span>
                    </span>
                  ) : (
                    <span>{item.label}</span>
                  )}
                  {item.selected && <Icon name="check" className="ml-auto text-accent" />}
                </button>
              )}
              {item.note && (
                <p className="flex items-center gap-2 px-3 py-1.5 text-2xs text-fg-muted">
                  <Icon name="info" />
                  {item.note}
                </p>
              )}
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
