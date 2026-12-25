/** Asks a DM role before the chosen fights of the history are deleted and names those that stay (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3) */
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';

interface DeleteFightsDialogProps {
  dictionary: TranslationDictionary;
  /** How many are deleted */
  count: number;
  /** Titles of the chosen fights that stay */
  left: readonly string[];
  busy: boolean;
  onClose: () => void;
  onDelete: () => void;
}

export default function DeleteFightsDialog({ dictionary, count, left, busy, onClose, onDelete }: DeleteFightsDialogProps) {
  const m = dictionary.encounters.manage;
  return (
    <Dialog
      open
      icon="trash"
      title={formatMessage(count === 1 ? m.deleteSelectedTitle.one : m.deleteSelectedTitle.many, { count })}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {dictionary.ui.cancel}
          </Button>
          <Button variant="danger" size="sm" icon="trash" busy={busy} onClick={onDelete}>
            {m.delete}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-fg-secondary">{m.keeps}</p>
        {left.length > 0 && <p className="text-sm text-warning">{formatMessage(m.left, { titles: left.join(', ') })}</p>}
      </div>
    </Dialog>
  );
}
