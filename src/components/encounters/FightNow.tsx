/**
 * Who acts right now in a running fight and what came of it so far (redesign,
 * stage 7): the DM's middle column begins with it, and players see it while
 * they wait for their turn.
 */
import type { ReactNode } from 'react';
import '../../i18n/parts/encounters';
import type { AttackRecord, Combatant } from '../../lib/encounters/state';
import ActionResult from './ActionResult';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import { conditionText } from './TargetPicker';
import '../../styles/fight.css';

interface FightNowProps {
  fight: Fight;
  current: Combatant;
  /** What the combatant still has this turn, where the head doesn't say it */
  economy?: ReactNode;
  /** What it did this turn; left out where the action panel shows it */
  records: readonly AttackRecord[];
  onOpen: (pid: string) => void;
}

export default function FightNow({ fight, current, economy, records, onOpen }: FightNowProps) {
  const { dictionary, t, isDm, portraits, say, busy, mine, rollDamage } = fight;
  return (
    <section className="space-y-3" aria-label={t.nowActing}>
      <div className="flex items-center gap-4">
        <CombatantAvatar combatant={current} portraits={portraits} size="lg" className="realm-fight-portrait--large" />
        <div className="realm-on-picture min-w-0 flex-1">
          <h3>
            <button type="button" className="realm-fight-heading realm-fight-heading--action realm-fight-heading--opens" aria-haspopup="dialog" onClick={() => onOpen(current.pid)}>
              {current.name}
            </button>
          </h3>
          <p className="text-2xs text-fg-secondary">{conditionText(current, isDm, dictionary)}</p>
          {economy}
        </div>
      </div>
      {records.length > 0 && (
        <ul className="realm-surface realm-list-rule" aria-label={t.thisTurn}>
          {records.map((record) => (
            <ActionResult key={`${record.seq}:${record.target}`} record={record} dictionary={dictionary} say={say} busy={!!busy} onDamage={mine(current) ? rollDamage : undefined} />
          ))}
        </ul>
      )}
    </section>
  );
}
