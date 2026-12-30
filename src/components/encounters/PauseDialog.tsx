/**
 * Asks DM roles before a fight is paused and lists what is still open
 * (plan 20261221_plan_next_stage/02_interface_polish.md, 4.2). Open rolls
 * stay open during the pause, so pausing is always possible.
 */
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import { openItems } from '../../lib/encounters/pause';
import type { EncounterState } from '../../lib/encounters/state';
import OpenItems from './OpenItems';

interface PauseDialogProps {
  open: boolean;
  state: EncounterState;
  dictionary: TranslationDictionary;
  busy: boolean;
  onClose: () => void;
  onPause: () => void;
}

export default function PauseDialog({ open, state, dictionary, busy, onClose, onPause }: PauseDialogProps) {
  const t = dictionary.encounters.pause;
  const waiting = open && openItems(state).length > 0;
  return (
    <Dialog
      open={open}
      title={t.dialogTitle}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {dictionary.ui.cancel}
          </Button>
          <Button variant="primary" busy={busy} onClick={onPause}>
            {waiting ? t.confirmAnyway : t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm">{t.dialogText}</p>
        <OpenItems state={state} dictionary={dictionary} />
      </div>
    </Dialog>
  );
}
