/**
 * Asks before a reward of a quest or the goods of a shop are handed out
 * again: somebody else did it already, or began to (`claimLoot`).
 */
import '../../../i18n/parts/base';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import type { LootBooking } from '../../../lib/items/lootPrefill';

interface PaidDialogProps {
  dictionary: TranslationDictionary;
  state: 'paid' | 'started';
  from: LootBooking['kind'];
  onStay: () => void;
  onAgain: () => void;
}

export default function PaidDialog({ dictionary, state, from, onStay, onAgain }: PaidDialogProps) {
  const t = dictionary.distribution.again;
  const { title, text } = t[from][state];
  return (
    <Dialog
      open
      title={title}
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
      <p className="text-sm text-fg">{text}</p>
    </Dialog>
  );
}
