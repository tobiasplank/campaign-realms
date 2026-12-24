/**
 * Ending a pursuit by hand (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): DM roles say how it ended for whoever fled, then go back
 * to the fight or end the encounter.
 */
import { useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import type { ChaseOffEvent } from '../../lib/encounters/events';
import { formatMessage } from '../../lib/ui/format';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import '../../styles/fight.css';

const FATES = ['escaped', 'caught', 'open'] as const;
type Fate = (typeof FATES)[number];

export default function PursuitEnd({ fight, onClose }: { fight: Fight; onClose: () => void }) {
  const { dictionary, state, portraits, busy, send, end } = fight;
  const t = dictionary.chase.end;
  const { track } = state;
  const [chosen, setChosen] = useState<ReadonlyMap<string, Fate>>(new Map());
  if (!track) return null;
  const quarry = state.combatants.filter((item) => track.pursuits.some((pursuit) => pursuit.quarry.includes(item.pid)));
  const fateOf = (pid: string): Fate => {
    const known = track.runners.find((runner) => runner.pid === pid)?.fate;
    return chosen.get(pid) ?? (known === 'escaped' || known === 'caught' ? known : state.holds.some((hold) => hold.target === pid) ? 'caught' : 'open');
  };
  const event = (): ChaseOffEvent => ({ t: 'chaseoff', ...(quarry.length > 0 ? { fates: quarry.map((item) => ({ pid: item.pid, fate: fateOf(item.pid) })) } : {}) });
  const finish = async (encounter: boolean) => {
    if (!(await send('chaseoff', [{ scope: 'all', event: event() }]))) return;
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
          {quarry.map((item) => (
            <li key={item.pid} className="realm-start-row">
              <CombatantAvatar combatant={item} portraits={portraits} size="sm" plain />
              <strong className="min-w-24 flex-1 break-words text-fg">{item.name}</strong>
              <SegmentedControl label={formatMessage(t.outcome, { name: item.name })} value={fateOf(item.pid)} options={FATES.map((value) => ({ value, label: t.fates[value] }))} onChange={(fate) => setChosen((all) => new Map(all).set(item.pid, fate))} />
            </li>
          ))}
        </ul>
        <p className="text-sm text-fg-secondary">{t.hint}</p>
      </div>
    </Dialog>
  );
}
