/**
 * Ending a pursuit by hand (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): DM roles say how it ended for whoever fled, then go back
 * to the fight or end the encounter.
 */
import { useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import { chaseEnding, endOptions, type EndChoice } from '../../lib/encounters/pursuitState';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import '../../styles/fight.css';

export default function PursuitEnd({ fight, onClose }: { fight: Fight; onClose: () => void }) {
  const { dictionary, state, portraits, busy, send, end } = fight;
  const t = dictionary.chase.end;
  const { track } = state;
  const [chosen, setChosen] = useState<ReadonlyMap<string, EndChoice>>(new Map());
  if (!track) return null;
  const quarry = state.combatants.filter((item) => track.pursuits.some((pursuit) => pursuit.quarry.includes(item.pid)));
  const labels = { ...dictionary.chase.result.groups, ...t.fates };
  const choose = (pid: string, fate: EndChoice | 'breathless' | 'stopped') =>
    setChosen((all) => {
      const next = new Map(all);
      // A stored end is kept by picking nothing
      if (fate === 'breathless' || fate === 'stopped') next.delete(pid);
      else next.set(pid, fate);
      return next;
    });
  const finish = async (encounter: boolean) => {
    if (!(await send('chaseoff', [{ scope: 'all', event: chaseEnding(state, chosen) }]))) return;
    onClose();
    if (encounter) await end();
  };
  return (
    <Dialog
      open
      size="lg"
      title={t.title}
      description={t.ask}
      icon="flag"
      closeLabel={dictionary.ui.close}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.goOn}
          </Button>
          <Button variant="secondary" icon="flag" disabled={busy !== null} onClick={() => void finish(true)}>
            {t.encounter}
          </Button>
          <Button variant="primary" icon="swords" disabled={busy !== null} onClick={() => void finish(false)}>
            {t.fight}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ul className="space-y-2">
          {quarry.map((item) => {
            const { standing, options } = endOptions(state, item.pid);
            return (
            <li key={item.pid} className="realm-start-row">
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain />
              <strong className="min-w-24 flex-1 break-words text-fg">{item.name}</strong>
              <SegmentedControl label={formatMessage(t.outcome, { name: item.name })} value={chosen.get(item.pid) ?? standing} options={options.map((value) => ({ value, label: labels[value] }))} onChange={(fate) => choose(item.pid, fate)} />
            </li>
            );
          })}
        </ul>
        <p className="text-sm text-fg-secondary">{t.hint}</p>
      </div>
    </Dialog>
  );
}
