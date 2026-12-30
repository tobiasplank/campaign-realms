/**
 * ConfirmDialog: the question before something is gone for good (pattern
 * "Quest löschen?" of the redesign, [UI-7]). The painted button keeps things
 * as they are, the dangerous way is red text. Rows and cards ask with
 * ConfirmBar instead.
 */
import type { ReactNode } from 'react';
import Button from './Button';
import Dialog from './Dialog';
import Icon, { type IconName } from './Icon';

interface ConfirmDialogProps {
  open: boolean;
  /** The question in a few words: "Quest löschen?" */
  title: string;
  /** What disappears, and for whom */
  children: ReactNode;
  /** What stays and what to think of, a line each */
  points?: readonly { icon: IconName; title: string; text: string }[];
  /** "Behalten", or "Abbrechen" where nothing would be kept */
  keepLabel: string;
  /** Says what happens: "Endgültig löschen" */
  label: string;
  closeLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ConfirmDialog({ open, title, children, points = [], keepLabel, label, closeLabel, busy = false, onConfirm, onClose }: ConfirmDialogProps) {
  return (
    <Dialog open={open} title={title} onClose={onClose} closeLabel={closeLabel} size="sm">
      <div className="space-y-4 pb-3">
        <p className="text-sm">{children}</p>
        {points.length > 0 && (
          <ul className="realm-surface realm-list-rule px-4">
            {points.map((point) => (
              <li key={point.title} className="flex items-center gap-3 py-3 text-xs">
                <Icon name={point.icon} className="shrink-0 text-xl text-fg-secondary" />
                <span>
                  <strong className="block text-sm">{point.title}</strong>
                  {point.text}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-col items-center gap-1 pt-1">
          <Button variant="primary" className="w-full max-w-80" onClick={onClose}>
            {keepLabel}
          </Button>
          <Button variant="danger" busy={busy} onClick={onConfirm}>
            {label}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
