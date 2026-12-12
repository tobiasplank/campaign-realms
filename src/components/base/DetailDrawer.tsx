/**
 * DetailDrawer: side panel for details next to a list (feedback 3.3), so the
 * list keeps its place. Right-hand panel on wide screens, bottom sheet on
 * small ones. Escape, the close button and the backdrop close it; focus moves
 * into the panel and back to the opener.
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
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="realm-drawer" data-open="true">
      <div className="realm-drawer__backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={panel} className="realm-drawer__panel" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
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
