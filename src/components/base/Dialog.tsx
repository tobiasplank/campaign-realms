/**
 * Dialog: a modal window for React islands (native <dialog>, so focus stays
 * inside and Escape closes it). Header with title and close button, a
 * scrolling body and an optional footer for the actions.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import Icon from './Icon';

interface DialogProps {
  open: boolean;
  title: string;
  /** Short line under the title */
  description?: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg';
}

export default function Dialog({ open, title, description, onClose, closeLabel, children, footer, size = 'md' }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a click on the backdrop closes; the native dialog closes with Escape
    <dialog
      ref={ref}
      className={`realm-dialog ${size === 'lg' ? 'realm-dialog--lg' : ''}`}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop (the dialog element itself) closes it
        if (event.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="realm-dialog__panel">
          <header className="flex items-start justify-between gap-3 px-5 py-4 border-b border-line-subtle">
            <div className="min-w-0">
              <h2 id={titleId} className="font-serif text-lg font-bold text-heading">
                {title}
              </h2>
              {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
            </div>
            <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
              <Icon name="close" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <footer className="flex flex-wrap items-center justify-end gap-2 px-5 py-3 border-t border-line-subtle">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
