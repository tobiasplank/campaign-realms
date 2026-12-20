/**
 * ConfirmBar: the question under a row or card after a destructive choice
 * from its ActionMenu ([UI-7]): what happens, Cancel and the action.
 */
import { useState, type ReactNode } from 'react';
import Button from './Button';

/** A pending confirmation: the row it belongs to, the question and the action */
export interface Confirmation {
  key: string;
  text: string;
  label: string;
  run: () => Promise<void>;
}

export default function ConfirmBar({ confirm, onClose, cancel }: { confirm: Confirmation; onClose: () => void; cancel: string }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-line bg-danger-surface p-3" role="alertdialog" aria-label={confirm.text}>
      <p className="text-sm text-fg">{confirm.text}</p>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>
          {cancel}
        </Button>
        <Button
          variant="danger"
          size="sm"
          onClick={() => {
            onClose();
            void confirm.run();
          }}
        >
          {confirm.label}
        </Button>
      </div>
    </div>
  );
}

/**
 * One pending confirmation for a list: `ask` from a menu action, `bar(key)`
 * under the row with that key.
 */
export function useConfirmation(cancel: string): { ask: (confirm: Confirmation) => void; bar: (key: string) => ReactNode } {
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  return {
    ask: setConfirm,
    bar: (key) => (confirm?.key === key ? <ConfirmBar confirm={confirm} onClose={() => setConfirm(null)} cancel={cancel} /> : null),
  };
}
