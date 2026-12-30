/**
 * Asks before a distribution is cancelled: what was entered is lost, and
 * the reward of a fight can still be handed out later while it is offered.
 */
import '../../../i18n/parts/base';
import '../../../i18n/parts/players';
import type { TranslationDictionary } from '../../../i18n/en';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';

interface CancelDialogProps {
  dictionary: TranslationDictionary;
  /** The reward of a fight is being handed out, and the past fights go on offering it */
  stillOffered: boolean;
  onStay: () => void;
  onLeave: () => void;
}

export default function CancelDialog({ dictionary, stillOffered, onStay, onLeave }: CancelDialogProps) {
  const t = dictionary.distribution.cancel;
  return (
    <Dialog
      open
      title={t.title}
      icon="package"
      closeLabel={dictionary.ui.close}
      onClose={onStay}
      footer={
        <>
          <Button variant="ghost" onClick={onLeave}>
            {t.leave}
          </Button>
          <Button variant="primary" onClick={onStay}>
            {t.stay}
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-sm text-fg">
        <p>{t.lost}</p>
        {stillOffered && <p>{t.fight}</p>}
      </div>
    </Dialog>
  );
}
