/**
 * Before a prepared encounter starts (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): who is
 * surprised, then the start. In a pursuit nobody is.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { EncounterPayload } from '../../lib/encounters/prepared';
import SurprisePicker, { styles, type SurprisePickerProps } from './SurprisePicker';

export { styles };

interface StartDialogProps extends Omit<SurprisePickerProps, 'participants' | 'value' | 'onChange'> {
  payload: EncounterPayload;
  busy: boolean;
  /** Another fight runs, so this one can't start */
  fightRunning: boolean;
  onClose: () => void;
  onStart: (surprised: ReadonlySet<string>) => void;
}

export default function StartDialog({ payload, busy, fightRunning, onClose, onStart, ...picker }: StartDialogProps) {
  const { dictionary } = picker;
  const t = dictionary.encounters;
  const [surprised, setSurprised] = useState<ReadonlySet<string>>(new Set());
  return (
    <Dialog
      open
      size="lg"
      icon="swords"
      title={payload.pursuit ? t.startNow : t.surprise.title}
      description={payload.name}
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <>
          {fightRunning && <p className="min-w-0 grow basis-64 text-xs text-warning">{t.surprise.running}</p>}
          <Button variant="primary" icon="swords" busy={busy} disabled={fightRunning} onClick={() => onStart(surprised)}>
            {t.startNow}
          </Button>
        </>
      }
    >
      {payload.pursuit ? <p className="text-sm text-fg-secondary">{t.surprise.pursuit}</p> : <SurprisePicker {...picker} participants={payload.participants} value={surprised} onChange={setSurprised} />}
    </Dialog>
  );
}
