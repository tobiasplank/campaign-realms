/** Asks a DM role before the chosen fights of the history are deleted and names those that stay (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3) */
import ConfirmDialog from '../base/ConfirmDialog';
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
    <ConfirmDialog
      open
      title={formatMessage(count === 1 ? m.deleteSelectedTitle.one : m.deleteSelectedTitle.many, { count })}
      points={left.length > 0 ? [{ icon: 'info', title: formatMessage(m.left, { titles: left.join(', ') }), text: '' }] : []}
      keepLabel={dictionary.ui.cancel}
      label={m.delete}
      closeLabel={dictionary.ui.close}
      busy={busy}
      onConfirm={onDelete}
      onClose={onClose}
    >
      {m.keeps}
    </ConfirmDialog>
  );
}
