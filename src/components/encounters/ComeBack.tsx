/**
 * Someone who stayed out after a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): what became of them, and for DM roles the way back into
 * the fight, with the initiative they had or a new one.
 */
import { useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import type { TranslationDictionary } from '../../i18n/en';
import { rollInitiative } from '../../lib/encounters/events';
import { chaseEnds } from '../../lib/encounters/pursuitState';
import { comeBack } from '../../lib/encounters/returnToFight';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import ChoiceRows from './ChoiceRows';
import type { Fight } from './fightActions';

/** Why someone is out of the fight */
export function outLabel({ encounters: { run } }: TranslationDictionary, state: EncounterState, pid: string): string {
  const item = state.combatants.find((other) => other.pid === pid);
  if (item && item.arrives !== null) return formatMessage(run.arrivesIn, { round: item.arrives });
  if (item && !item.there) return run.notComing;
  const fate = chaseEnds(state).get(pid)?.fate;
  return fate ? run.summary.outcome[fate] : run.out;
}

export default function ComeBack({ fight, item }: { fight: Fight; item: Combatant }) {
  const { dictionary, t, busy, send, sheetMod } = fight;
  const [asking, setAsking] = useState(false);
  const [anew, setAnew] = useState(false);
  const { initiative } = item;
  const back = (roll: boolean) => {
    setAsking(false);
    void send(`away:${item.pid}`, [{ scope: 'all', event: comeBack(item, roll ? () => rollInitiative(sheetMod(item) ?? item.initMod) : null) }]);
  };
  return (
    <>
      <Button size="sm" icon="undo" aria-label={formatMessage(t.comeBackNamed, { name: item.name })} busy={busy === `away:${item.pid}`} disabled={busy !== null} onClick={() => (initiative === null ? back(true) : setAsking(true))}>
        {t.comeBack}
      </Button>
      {asking && initiative !== null && (
        <Dialog
          open
          size="sm"
          title={formatMessage(t.comeBackTitle, { name: item.name })}
          onClose={() => setAsking(false)}
          closeLabel={dictionary.ui.close}
          footer={
            <>
              <Button onClick={() => setAsking(false)}>{dictionary.ui.cancel}</Button>
              <Button variant="primary" disabled={busy !== null} onClick={() => back(anew)}>
                {t.comeBack}
              </Button>
            </>
          }
        >
          <ChoiceRows
            label={formatMessage(t.comeBackNamed, { name: item.name })}
            value={anew ? 'roll' : 'keep'}
            options={[
              { value: 'keep', label: formatMessage(t.comeBackWith, { value: initiative }), hint: t.comeBackWithHint },
              { value: 'roll', label: t.comeBackRoll },
            ]}
            onChange={(way) => setAnew(way === 'roll')}
          />
        </Dialog>
      )}
    </>
  );
}
