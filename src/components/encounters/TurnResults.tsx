/**
 * What came of this turn's attacks and saves against a combatant, with the
 * outcomes DM roles set (split from EncounterRun.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9); nothing without results.
 */
import { settledBeforePause } from '../../lib/encounters/pause';
import type { Combatant } from '../../lib/encounters/state';
import { ResultChips } from './EncounterAttacks';
import type { Fight } from './fightActions';

export default function TurnResults({ fight, item, className }: { fight: Fight; item: Combatant; className: string }) {
  const { dictionary, isDm, busy, state, nameOf, resolve } = fight;
  const results = state.attacks.filter((record) => record.target === item.pid && record.seq > state.turnSeq);
  if (results.length === 0) return null;
  return (
    <div className={className}>
      <ResultChips dictionary={dictionary} settled={(record) => settledBeforePause(state, record)} records={results} isDm={isDm} busy={busy !== null} name={nameOf} onResolve={(record, outcome) => void resolve(record, outcome)} />
    </div>
  );
}
