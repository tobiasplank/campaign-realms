/**
 * DetailDrawer: side panel for details next to a list (feedback 3.3), so the
 * list keeps its place. Right-hand panel on wide screens, bottom sheet on
 * small ones. The page is neither dimmed nor blocked: clicking another
 * entry while it is open shows that one. A press outside, Escape and the
 * close button close it; focus moves into the panel and back to the opener.
 *
 * A modal dialog covers everything outside it, whatever its z-index. Opened
 * from one (a quest paper, a wizard dialog), the drawer is therefore placed
 * inside that dialog and shown as a popover, which puts it above the dialog
 * and frees it from the dialog's size and animation.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import SheetGrip, { useSheetSwipe } from './SheetGrip';

interface DetailDrawerProps {
  open: boolean;
  title: string;
  /** Short line under the title, e.g. "Level 2 evocation" */
  subtitle?: string;
  /** Own line between title and subtitle, e.g. the rarity */
  note?: ReactNode;
  /** Small picture or symbol left of the title */
  picture?: ReactNode;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
  /** Optional actions at the bottom (e.g. "Choose") */
  footer?: ReactNode;
}

/** The modal dialog on top, if any */
const topDialog = (): Element | null => [...document.querySelectorAll('dialog:modal')].at(-1) ?? null;

export default function DetailDrawer({ open, title, subtitle, note, picture, onClose, closeLabel, children, footer }: DetailDrawerProps) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Where the open drawer lives: the page, or the dialog it was opened from
  const [host, setHost] = useState<Element | null>(null);
  const opener = useRef<Element | null>(null);
  // A new onClose on every render must not move the focus back to the panel
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const swiped = useSheetSwipe(panel, onClose, host);

  useLayoutEffect(() => {
    setHost(open ? (topDialog() ?? document.body) : null);
  }, [open]);

  useEffect(() => {
    if (!host) return;
    const dialog = host === document.body ? null : host;
    opener.current = document.activeElement;
    if (dialog) root.current?.showPopover();
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // Escape answers the topmost layer only: a dialog above the drawer first, the drawer before its own dialog
      if (event.key !== 'Escape' || topDialog() !== dialog) return;
      if (dialog) event.preventDefault();
      closeRef.current();
    };
    const onHostClose = () => closeRef.current();
    // A press outside closes it (the page stays usable: pressing another entry closes this one and its click opens that one).
    // Presses in other layers opened on top (dialogs, menus, toasts) do not count as outside.
    const isOutside = (target: EventTarget | null) => {
      if (!(target instanceof Element) || panel.current?.contains(target)) return false;
      const layer = target.closest('dialog, [role="dialog"], [role="menu"], [role="listbox"], .realm-toaster');
      return !layer || layer === dialog;
    };
    const onPress = (event: PointerEvent) => {
      if (isOutside(event.target) && !swiped.current?.question()) closeRef.current();
    };
    // On phones a press beside what was typed asks first; the question waits for the click, or that would answer it
    const onClick = (event: MouseEvent) => {
      const ask = isOutside(event.target) ? swiped.current?.question() : null;
      if (!ask) return;
      event.preventDefault();
      event.stopPropagation();
      ask();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('click', onClick, true);
    dialog?.addEventListener('close', onHostClose);
    return () => {
      dialog?.removeEventListener('close', onHostClose);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('click', onClick, true);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [host, swiped]);

  if (!open || !host) return null;

  return createPortal(
    <div ref={root} className="realm-drawer" data-open="true" popover={host === document.body ? undefined : 'manual'}>
      <div ref={panel} className="realm-drawer__panel" role="dialog" aria-modal="false" aria-labelledby={titleId} tabIndex={-1}>
        <SheetGrip label={closeLabel} onClose={onClose} />
        <header data-sheet-head="" className="realm-drawer__header">
          <div className="flex min-w-0 items-center gap-3">
            {picture}
            <div className="min-w-0">
              <h2 id={titleId} className="realm-drawer__title">
                {title}
              </h2>
              {note}
              {subtitle && <p className="text-xs text-fg-muted">{subtitle}</p>}
            </div>
          </div>
          <button type="button" className="realm-drawer__close realm-sheet-x" onClick={onClose} aria-label={closeLabel}>
            <Icon name="close" />
          </button>
        </header>
        <div className="realm-drawer__body">{children}</div>
        {footer && <footer className="realm-drawer__footer">{footer}</footer>}
      </div>
    </div>,
    host,
  );
}
