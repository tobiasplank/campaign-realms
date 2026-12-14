/**
 * DetailDrawer: side panel for details next to a list (feedback 3.3), so the
 * list keeps its place. Right-hand panel on wide screens, bottom sheet on
 * small ones. The page is neither dimmed nor blocked: clicking another
 * entry while it is open shows that one. A press outside, Escape and the
 * close button close it; focus moves into the panel and back to the opener.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';

interface DetailDrawerProps {
  open: boolean;
  title: string;
  /** Short line under the title, e.g. "Level 2 evocation" */
  subtitle?: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
  /** Optional actions at the bottom (e.g. "Choose") */
  footer?: ReactNode;
}

export default function DetailDrawer({ open, title, subtitle, onClose, closeLabel, children, footer }: DetailDrawerProps) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  // A new onClose on every render must not move the focus back to the panel
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current();
    };
    // A press outside closes it (the page stays usable: pressing another entry closes this one and its click opens that one).
    // Presses in other layers opened on top (dialogs, menus, toasts) do not count as outside.
    const onPress = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || panel.current?.contains(target)) return;
      if (target.closest('dialog, [role="dialog"], [role="menu"], [role="listbox"], .realm-toaster')) return;
      closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="realm-drawer" data-open="true">
      <div ref={panel} className="realm-drawer__panel" role="dialog" aria-modal="false" aria-labelledby={titleId} tabIndex={-1}>
        <header className="realm-drawer__header">
          <div className="min-w-0">
            <h2 id={titleId} className="font-serif text-lg font-bold text-heading">
              {title}
            </h2>
            {subtitle && <p className="text-xs text-fg-muted">{subtitle}</p>}
          </div>
          <button type="button" className="realm-drawer__close" onClick={onClose} aria-label={closeLabel}>
            <Icon name="close" />
          </button>
        </header>
        <div className="realm-drawer__body">{children}</div>
        {footer && <footer className="realm-drawer__footer">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
