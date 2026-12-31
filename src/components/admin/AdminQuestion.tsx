/**
 * A question of the admin area that needs more than a sentence: a reason, a
 * list of what changes, or a way that is no danger (redesign, stage 11). The
 * painted button is the harmless way: it keeps things as they are, or, with
 * `harmless`, does what the title asks. Plain questions use ConfirmDialog.
 */
import type { ReactNode } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';

interface AdminQuestionProps {
  open: boolean;
  title: string;
  children: ReactNode;
  /** Says what happens: "Konto sperren" */
  label: string;
  cancelLabel: string;
  closeLabel: string;
  harmless?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function AdminQuestion({ open, title, children, label, cancelLabel, closeLabel, harmless = false, busy = false, onConfirm, onClose }: AdminQuestionProps) {
  return (
    <Dialog open={open} title={title} onClose={onClose} closeLabel={closeLabel} size="sm">
      <div className="space-y-4 pb-3 text-sm">
        {children}
        <div className="flex flex-col items-center gap-1 pt-1">
          {harmless ? (
            <>
              <Button variant="primary" className="w-full max-w-80" busy={busy} onClick={onConfirm}>
                {label}
              </Button>
              <Button variant="ghost" onClick={onClose}>
                {cancelLabel}
              </Button>
            </>
          ) : (
            <>
              <Button variant="primary" className="w-full max-w-80" onClick={onClose}>
                {cancelLabel}
              </Button>
              <Button variant="danger" busy={busy} onClick={onConfirm}>
                {label}
              </Button>
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}
