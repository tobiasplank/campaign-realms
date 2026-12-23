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
import { formatMessage } from '../../lib/ui/format';

/** What is still open in the fight, one line each; nothing when all is done */
export function OpenItems({ state, dictionary }: { state: EncounterState; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.pause;
  const open = openItems(state);
  if (open.length === 0) return null;
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name || dictionary.cockpitChat.encounter.someone;
  return (
    <div className="space-y-1 rounded-lg border border-warning-line bg-warning-surface px-3 py-2 text-sm">
      <p className="font-semibold text-warning">{t.openTitle}</p>
      <ul className="list-disc space-y-0.5 pl-5 text-fg">
        {open.map((item) => (
          <li key={`${item.kind}:${item.pid}`}>{formatMessage(t.open[item.kind], { name: nameOf(item.pid) })}</li>
        ))}
      </ul>
      <p className="text-xs text-fg-secondary">{t.openHint}</p>
    </div>
  );
}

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
      icon="circle-pause"
      title={t.dialogTitle}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onClose}>
            {dictionary.ui.cancel}
          </Button>
          <Button variant="primary" size="sm" icon="circle-pause" busy={busy} onClick={onPause}>
            {waiting ? t.confirmAnyway : t.confirm}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-fg-secondary">{t.dialogText}</p>
        <OpenItems state={state} dictionary={dictionary} />
      </div>
    </Dialog>
  );
}
