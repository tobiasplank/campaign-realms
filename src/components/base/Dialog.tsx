/**
 * Dialog: a modal window for React islands (native <dialog>, so focus stays
 * inside and Escape closes it). Header with title and close button, a
 * scrolling body and an optional footer for the actions.
 *
 * `frame` puts the ornaments of the chosen frame set around the panel, for
 * dialogs that open a moment of the campaign (session start, invite, release
 * notes; plan 20261220_plan_session_and_sheet_polish.md, phase 1). Ordinary
 * form dialogs stay plain; the plain set "schlicht" shows the plain panel.
 */
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import Icon, { type IconName } from './Icon';
import SheetGrip from './SheetGrip';
import { openModal, ownCancel } from '../../lib/ui/modal';

interface DialogProps {
  open: boolean;
  title: string;
  /** Short line under the title */
  description?: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
  footer?: ReactNode;
  /** A painting behind the title (`realm-note-scene`); beside the scroll area, so it stays while the text moves */
  scene?: ReactNode;
  /** `wide`: a large view with a picture beside its text */
  size?: 'sm' | 'md' | 'lg' | 'wide';
  /** Symbol before the title */
  icon?: IconName;
  /** Color class of the symbol (default: accent) */
  iconClassName?: string;
  /** What is entered takes effect at once or is still there next time: swiping it away asks nothing */
  keepsInput?: boolean;
  /** Something is entered that no field shows (a picture, a list, a row that was folded): swiping it away asks. `false`: fields that went away have been stored (sheetInput.ts) */
  unsaved?: boolean;
}

export default function Dialog({ open, title, description, onClose, closeLabel, children, footer, scene, size = 'md', icon, iconClassName = 'text-accent', keepsInput, unsaved }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) openModal(dialog);
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // A dialog taken out of the page while it is open gives the focus back only when it closes before that
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);

  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events, jsx-a11y-x/no-noninteractive-element-interactions -- a click on the backdrop closes; the native dialog closes with Escape
    <dialog
      ref={ref}
      className={['realm-dialog', size !== 'md' && `realm-dialog--${size}`].filter(Boolean).join(' ')}
      data-keeps-input={keepsInput || undefined}
      data-unsaved={unsaved}
      aria-labelledby={titleId}
      onCancel={ownCancel(onClose)}
      onClick={(event) => {
        // A click on the backdrop (the dialog element itself) closes it
        if (event.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="realm-dialog__panel">
          {scene}
          <SheetGrip label={closeLabel} onClose={onClose} />
          <header data-sheet-head="" className="realm-dialog__head flex items-start justify-between gap-3 px-5 pt-4 pb-2">
            <div className="min-w-0">
              <h2 id={titleId} className="flex items-center gap-2 font-serif text-2xl font-medium leading-tight text-heading">
                {icon && <Icon name={icon} className={iconClassName} />}
                {title}
              </h2>
              {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
            </div>
            <button type="button" className="realm-btn realm-btn--icon realm-sheet-x -mr-2 shrink-0" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
              <Icon name="close" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto px-5 pt-4 pb-6">{children}</div>
          {footer && <footer className="realm-dialog__foot flex flex-wrap items-center justify-end gap-2 px-5 pt-2 pb-4">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
