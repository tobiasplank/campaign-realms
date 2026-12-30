/**
 * Before a prepared encounter starts (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): who is
 * surprised, then the start. In a pursuit nobody is. While another fight runs,
 * it asks to pause that one first.
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { EncounterPayload } from '../../lib/encounters/prepared';
import { formatMessage } from '../../lib/ui/format';
import SurprisePicker, { styles, type SurprisePickerProps } from './SurprisePicker';

export { styles };

interface StartDialogProps extends Omit<SurprisePickerProps, 'participants' | 'value' | 'onChange'> {
  payload: EncounterPayload;
  busy: boolean;
  /** Another fight runs, so this one can't start yet */
  running: { title: string; href: string; onPause: () => void } | null;
  onClose: () => void;
  onStart: (surprised: ReadonlySet<string>) => void;
}

export default function StartDialog({ payload, busy, running, onClose, onStart, ...picker }: StartDialogProps) {
  const { dictionary } = picker;
  const t = dictionary.encounters;
  const [surprised, setSurprised] = useState<ReadonlySet<string>>(new Set());
  if (running)
    return (
      <Dialog
        open
        size="sm"
        title={t.surprise.running.title}
        closeLabel={dictionary.ui.close}
        onClose={onClose}
        footer={
          <>
            <a className="realm-btn" href={running.href}>
              {t.stage.join}
            </a>
            <Button variant="primary" icon="circle-pause" busy={busy} onClick={running.onPause}>
              {t.surprise.running.pause}
            </Button>
          </>
        }
      >
        <p className="text-sm">{formatMessage(t.surprise.running.text, { title: running.title })}</p>
      </Dialog>
    );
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
        <Button variant="primary" icon="swords" busy={busy} onClick={() => onStart(surprised)}>
          {t.startNow}
        </Button>
      }
    >
      {payload.pursuit ? <p className="text-sm text-fg-secondary">{t.surprise.pursuit}</p> : <SurprisePicker {...picker} participants={payload.participants} value={surprised} onChange={setSurprised} />}
    </Dialog>
  );
}
