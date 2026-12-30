/**
 * Editing a past fight (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 3): title, result and a note for every member. The log and the
 * numbers stay; what differs from the first report is marked for everyone.
 * A paused fight has no result yet, so only title and note show (FB-5).
 */
import { useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import TextField from '../base/TextField';
import ChoiceRows from './ChoiceRows';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import { outcomeOf } from '../../lib/encounters/card';
import { TITLE_MAX, type EncounterResult } from '../../lib/encounters/events';
import { REPORT_NOTE_MAX } from '../../lib/encounters/report';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import '../../styles/fight.css';

const RESULTS = ['victory', 'defeat', 'draw'] as const;

interface EditFightDialogProps {
  dictionary: TranslationDictionary;
  /** As it reads now */
  fight: { title: string; note: string; result?: EncounterResult | null };
  /** What title and result were at first */
  first: { title: string; result?: EncounterResult | null };
  save: (edit: { title: string; note: string; result: EncounterResult | null }) => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
}

export default function EditFightDialog({ dictionary, fight, first, save: store, onClose, onSaved }: EditFightDialogProps) {
  const t = dictionary.encounters.manage;
  const names = dictionary.encounters.card.status;
  const [title, setTitle] = useState(fight.title);
  const [result, setResult] = useState(fight.result ?? null);
  const [note, setNote] = useState(fight.note);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await store({ title, result, note });
      showToast(t.saved);
      onSaved();
      onClose();
    } catch (err) {
      console.error('[encounters] Changing the fight failed:', err);
      showToast(t.saveFailed, 'danger');
      onSaved();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={t.editTitle}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {dictionary.ui.cancel}
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void save()}>
            {t.save}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="space-y-1">
          <TextField label={t.title} value={title} onChange={setTitle} maxLength={TITLE_MAX} />
          {title.trim() !== first.title && <p className="text-2xs text-fg-secondary">{formatMessage(t.originalTitle, { title: first.title || dictionary.encounters.run.untitled })}</p>}
        </div>
        {fight.result !== undefined && (
          <div className="space-y-3">
            <h3 className="realm-fight-heading">{t.outcome}</h3>
            <ChoiceRows label={t.outcome} options={RESULTS.map((value) => ({ value, label: names[value], hint: t.outcomes[value] }))} value={result ?? 'draw'} onChange={(next) => setResult(next === 'draw' ? null : next)} />
            {result !== (first.result ?? null) && <p className="text-2xs text-fg-secondary">{formatMessage(t.originally, { result: names[outcomeOf(first.result ?? null)] })}</p>}
          </div>
        )}
        <TextField label={t.note} value={note} onChange={setNote} rows={3} maxLength={REPORT_NOTE_MAX} hint={fight.result !== undefined ? t.noteHint : t.noteHintPaused} />
      </div>
    </Dialog>
  );
}
