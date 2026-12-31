/**
 * Asks before a reward of a quest is handed out again: somebody else did it
 * already, or began to (`claimQuestParts`).
 */
import '../../../i18n/parts/base';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';

interface PaidDialogProps {
  dictionary: TranslationDictionary;
  state: 'paid' | 'started';
  onStay: () => void;
  onAgain: () => void;
}

export default function PaidDialog({ dictionary, state, onStay, onAgain }: PaidDialogProps) {
  const t = dictionary.distribution.again;
  return (
    <Dialog
      open
      title={t[state].title}
      icon="coins"
      closeLabel={dictionary.ui.close}
      onClose={onStay}
      footer={
        <>
          <Button variant="ghost" onClick={onAgain}>
            {t.anyway}
          </Button>
          <Button variant="primary" onClick={onStay}>
            {t.stay}
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg">{t[state].text}</p>
    </Dialog>
  );
}
