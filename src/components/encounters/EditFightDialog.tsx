/**
 * Editing a past fight (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 3): title, result and a note for every member. The log and the
 * numbers stay; what differs from the first report is marked for everyone.
 */
import { useId, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { outcomeOf } from '../../lib/encounters/card';
import { TITLE_MAX, type EncounterResult } from '../../lib/encounters/events';
import { REPORT_NOTE_MAX } from '../../lib/encounters/report';
import { saveReportEdit, type OpenReport } from '../../lib/encounters/reports';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { STATUS_ICONS } from './FightCard';

const RESULTS: readonly (EncounterResult | null)[] = ['victory', 'defeat', null];

interface EditFightDialogProps {
  dictionary: TranslationDictionary;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  report: OpenReport;
  onClose: () => void;
  onSaved: () => void;
}

export default function EditFightDialog({ dictionary, campaignId, keys, identity, report, onClose, onSaved }: EditFightDialogProps) {
  const t = dictionary.encounters.manage;
  const names = dictionary.encounters.card.status;
  const stored = report.report;
  const first = { title: stored.edited?.title ?? stored.title, result: stored.edited?.result !== undefined ? stored.edited.result : stored.result };
  const [title, setTitle] = useState(stored.title);
  const [result, setResult] = useState(stored.result);
  const [note, setNote] = useState(stored.note ?? '');
  const [busy, setBusy] = useState(false);
  const id = useId();
  const save = async () => {
    setBusy(true);
    try {
      await saveReportEdit(campaignId, report, { title, result, note }, keys, identity);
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
      icon="pencil"
      title={t.editTitle}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {dictionary.ui.cancel}
          </Button>
          <Button variant="primary" size="sm" icon="check" busy={busy} onClick={() => void save()}>
            {t.save}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <label htmlFor={`${id}-title`} className="text-xs font-semibold text-fg">
            {t.title}
          </label>
          <input id={`${id}-title`} className="realm-input w-full" value={title} maxLength={TITLE_MAX} onChange={(event) => setTitle(event.target.value)} />
          {title.trim() !== first.title && <p className="text-2xs text-fg-muted">{formatMessage(t.originalTitle, { title: first.title || dictionary.encounters.run.untitled })}</p>}
        </div>
        <div className="space-y-1">
          <span id={`${id}-result`} className="block text-xs font-semibold text-fg">
            {t.result}
          </span>
          <div role="group" aria-labelledby={`${id}-result`} className="flex flex-wrap gap-2">
            {RESULTS.map((value) => (
              <button key={outcomeOf(value)} type="button" className="realm-filter-chip inline-flex items-center gap-1.5" aria-pressed={result === value} onClick={() => setResult(value)}>
                <Icon name={STATUS_ICONS[outcomeOf(value)]} />
                {names[outcomeOf(value)]}
              </button>
            ))}
          </div>
          {result !== first.result && <p className="text-2xs text-fg-muted">{formatMessage(t.originally, { result: names[outcomeOf(first.result)] })}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-note`} className="text-xs font-semibold text-fg">
            {t.note}
          </label>
          <textarea id={`${id}-note`} className="realm-input min-h-24 w-full" value={note} maxLength={REPORT_NOTE_MAX} onChange={(event) => setNote(event.target.value)} />
          <p className="text-2xs text-fg-muted">{t.noteHint}</p>
        </div>
      </div>
    </Dialog>
  );
}
