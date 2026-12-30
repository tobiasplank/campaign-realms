/**
 * Asks DM roles before a fight is paused and lists what is still open
 * (plan 20261221_plan_next_stage/02_interface_polish.md, 4.2). Open rolls
 * stay open during the pause, so pausing is always possible.
 */
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import Icon, { type IconName } from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/encounters';
import { openItems } from '../../lib/encounters/pause';
import type { EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/fight.css';

const ICONS: Record<ReturnType<typeof openItems>[number]['kind'], IconName> = { damage: 'dices', save: 'shield', concentration: 'sparkles', decide: 'circle-help' };

/** What is still open in the fight, one line each; nothing when all is done */
export function OpenItems({ state, dictionary }: { state: EncounterState; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.pause;
  const open = openItems(state);
  if (open.length === 0) return null;
  const nameOf = (pid: string) => state.combatants.find((item) => item.pid === pid)?.name || dictionary.cockpitChat.encounter.someone;
  return (
    <section className="space-y-2">
      <h3 className="realm-fight-heading">{t.openTitle}</h3>
      <ul className="realm-surface realm-list-rule realm-fight-states">
        {open.map((item) => (
          <li key={`${item.kind}:${item.pid}`}>
            <Icon name={ICONS[item.kind]} className="shrink-0 text-xl text-fg-secondary" />
            <span className="min-w-0 flex-1">{formatMessage(t.open[item.kind], { name: nameOf(item.pid) })}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-fg-secondary">{t.openHint}</p>
    </section>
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
