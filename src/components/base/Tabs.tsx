/**
 * Tabs: React tab bar with the look of TabButton.astro (.realm-tab). The
 * parent renders the panels with `tabPanelProps(id)`. Arrow keys, Home and
 * End move between tabs (WAI-ARIA tabs pattern, automatic activation).
 * Too many tabs for the width scroll horizontally; with `compact` the
 * labels hide below `sm` and stay as accessible names (`compact="others"`:
 * all but the open tab's); with `stacked` the tabs share the width and their
 * symbols stand above the words.
 */
import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import Icon from './Icon';
import type { IconName } from '../../lib/icons/registry.generated';

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon?: IconName;
  /** Small number after the label (e.g. search hits) */
  count?: number;
  disabled?: boolean;
}

interface TabsProps<T extends string> {
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  variant?: 'underline' | 'pill';
  /** Icon only below `sm`; `others`: the open tab keeps its word there */
  compact?: boolean | 'others';
  /** Symbols above the words on every width */
  stacked?: boolean;
  /** Prefix of the tab and panel ids; defaults to a generated id */
  idPrefix?: string;
  className?: string;
}

export const tabId = (prefix: string, id: string) => `${prefix}-tab-${id}`;
export const panelId = (prefix: string, id: string) => `${prefix}-panel-${id}`;

/** Attributes of the panel that belongs to a tab */
export function tabPanelProps(prefix: string, id: string, active: boolean) {
  return { id: panelId(prefix, id), role: 'tabpanel', 'aria-labelledby': tabId(prefix, id), hidden: !active, tabIndex: 0 } as const;
}

export default function Tabs<T extends string>({ tabs, value, onChange, label, variant = 'underline', compact = false, stacked = false, idPrefix, className }: TabsProps<T>) {
  const generated = useId();
  const prefix = idPrefix ?? generated;
  const list = useRef<HTMLDivElement>(null);

  // Bars that scroll sideways (phones) keep the open tab in view, also when a swipe or the address opened it
  useEffect(() => {
    const bar = list.current;
    const open = bar?.querySelector('[aria-selected="true"]')?.getBoundingClientRect();
    if (!bar || !open) return;
    const view = bar.getBoundingClientRect();
    const by = open.left < view.left ? open.left - view.left : open.right > view.right ? open.right - view.right : 0;
    if (by !== 0) bar.scrollBy({ left: by, behavior: 'instant' });
  }, [value]);

  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    const enabled = tabs.filter((tab) => !tab.disabled);
    const index = enabled.findIndex((tab) => tab.id === value);
    let next: TabItem<T> | undefined;
    if (event.key === 'ArrowRight') next = enabled[(index + 1) % enabled.length];
    else if (event.key === 'ArrowLeft') next = enabled[(index - 1 + enabled.length) % enabled.length];
    else if (event.key === 'Home') next = enabled[0];
    else if (event.key === 'End') next = enabled[enabled.length - 1];
    if (!next) return;
    event.preventDefault();
    onChange(next.id);
    list.current?.querySelector<HTMLButtonElement>(`#${CSS.escape(tabId(prefix, next.id))}`)?.focus();
  };

  return (
    <div ref={list} role="tablist" aria-label={label} className={`realm-tabs${stacked ? ' realm-tabs--fill realm-tabs--stacked' : ''}${className ? ` ${className}` : ''}`}>
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            id={tabId(prefix, tab.id)}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={panelId(prefix, tab.id)}
            aria-label={compact ? tab.label : undefined}
            title={compact ? tab.label : undefined}
            tabIndex={active ? 0 : -1}
            disabled={tab.disabled}
            className={`realm-tab realm-tab--${variant}`}
            onClick={() => onChange(tab.id)}
            onKeyDown={move}
          >
            {tab.icon && <Icon name={tab.icon} className="realm-tab__icon" />}
            <span className={compact && !(compact === 'others' && active) ? 'max-sm:sr-only' : undefined}>{tab.label}</span>
            {tab.count !== undefined && <span className="realm-tab__count">{tab.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
