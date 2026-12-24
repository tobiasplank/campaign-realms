/**
 * Someone who stayed out after a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): what became of them, and for DM roles the way back into
 * the fight, with the initiative they had or a new one.
 */
import { useState } from 'react';
import '../../i18n/parts/encounters';
import type { TranslationDictionary } from '../../i18n/en';
import { rollInitiative } from '../../lib/encounters/events';
import { chaseEnds } from '../../lib/encounters/pursuitState';
import { comeBack } from '../../lib/encounters/returnToFight';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import type { Fight } from './fightActions';

/** Why someone is out of the fight */
export function outLabel({ encounters: { run } }: TranslationDictionary, state: EncounterState, pid: string): string {
  const fate = chaseEnds(state).get(pid)?.fate;
  return fate === 'escaped' ? run.away : fate === 'caught' ? run.caughtOut : run.out;
}

export default function ComeBack({ fight, item }: { fight: Fight; item: Combatant }) {
  const { t, full, busy, send, sheetMod } = fight;
  const [asking, setAsking] = useState(false);
  const { initiative } = item;
  const back = (anew: boolean) => {
    const events = comeBack(full, item, anew ? () => rollInitiative(sheetMod(item) ?? item.initMod) : null);
    void send(`away:${item.pid}`, events.map((event) => ({ scope: 'all' as const, event })));
  };
  if (!asking || initiative === null)
    return (
      <Button size="sm" variant="secondary" icon="undo" aria-label={formatMessage(t.comeBackNamed, { name: item.name })} busy={busy === `away:${item.pid}`} disabled={busy !== null} onClick={() => (initiative === null ? back(true) : setAsking(true))}>
        {t.comeBack}
      </Button>
    );
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={formatMessage(t.comeBackNamed, { name: item.name })}>
      <Button size="sm" variant="secondary" icon="undo" disabled={busy !== null} onClick={() => back(false)}>
        {formatMessage(t.comeBackWith, { value: initiative })}
      </Button>
      <Button size="sm" variant="secondary" icon="dices" disabled={busy !== null} onClick={() => back(true)}>
        {t.comeBackRoll}
      </Button>
    </div>
  );
}
