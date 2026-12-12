/**
 * ActionMenu: the three-dot menu of a row or card (React islands).
 * A button opens a list of actions; Escape, a click outside or choosing an
 * action closes it. Arrow keys move between the actions.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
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
}

interface ActionMenuProps {
  /** Accessible name of the trigger, e.g. "Actions for Bram" */
  label: string;
  items: ActionMenuItem[];
  align?: 'left' | 'right';
  /** Shown instead of the menu while an action runs */
  busy?: boolean;
}

export default function ActionMenu({ label, items, align = 'right', busy = false }: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  // The side the menu opens to; flips when the preferred side leaves the content area
  const [side, setSide] = useState(align);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useLayoutEffect(() => {
    if (!open || !root.current || !list.current) return;
    const trigger = root.current.getBoundingClientRect();
    const width = list.current.offsetWidth;
    // The page's content area: fixed sidebars and ribbons lie outside it
    const area = (root.current.closest('main') ?? document.documentElement).getBoundingClientRect();
    const fitsRight = trigger.right - width >= area.left;
    const fitsLeft = trigger.left + width <= area.right;
    setSide(align === 'right' ? (fitsRight || !fitsLeft ? 'right' : 'left') : fitsLeft || !fitsRight ? 'left' : 'right');
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    // Focus the first action so keyboard users can move on directly
    list.current?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const move = (step: number) => {
    const entries = [...(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
    if (entries.length === 0) return;
    const index = entries.indexOf(document.activeElement as HTMLElement);
    entries[(index + step + entries.length) % entries.length].focus();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      setOpen(false);
      root.current?.querySelector<HTMLElement>('button')?.focus();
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
    <div ref={root} className="relative inline-flex" onKeyDown={onKeyDown}>
      <button
        type="button"
        className="realm-action-menu__trigger"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={busy}
        onClick={() => setOpen(!open)}
      >
        <Icon name={busy ? 'loader' : 'more'} className={busy ? 'animate-spin' : undefined} />
      </button>
      {open && (
        <div ref={list} id={menuId} role="menu" aria-label={label} className={`realm-action-menu ${side === 'right' ? 'right-0' : 'left-0'}`}>
          {items.map((item) =>
            item.href && !item.disabled ? (
              <a key={item.id} role="menuitem" href={item.href} className={itemClass(item)} onClick={() => setOpen(false)}>
                {item.icon && <Icon name={item.icon} className="opacity-80" />}
                <span>{item.label}</span>
              </a>
            ) : (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                aria-disabled={item.disabled || undefined}
                className={itemClass(item)}
                onClick={() => {
                  if (item.disabled) return;
                  setOpen(false);
                  item.onSelect?.();
                }}
              >
                {item.icon && <Icon name={item.icon} className="opacity-80" />}
                <span>{item.label}</span>
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
