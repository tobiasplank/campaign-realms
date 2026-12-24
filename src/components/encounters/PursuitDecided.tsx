/**
 * A pursuit nobody runs in any more on one side (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): how it stands for everyone, and for DM roles the ways on.
 */
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import type { ChaseOffEvent } from '../../lib/encounters/events';
import { quarryFate, trackEnds } from '../../lib/encounters/pursuitState';
import Button from '../base/Button';
import ChaseGroups from './ChaseGroups';
import type { Fight } from './fightActions';
import { combatantOf } from './useFight';
import '../../styles/chase.css';

export default function PursuitDecided({ fight, decided }: { fight: Fight; decided: 'quarry' | 'pursuers' }) {
  const { dictionary, state, isDm, busy, portraits, onLoot, send, end } = fight;
  const t = dictionary.chase.result;
  const ends = trackEnds(state);
  /** Whoever nobody hunts any more got away; who is out already keeps how it ended */
  const event = (): ChaseOffEvent => {
    const fates = ends.flatMap(({ pid, side }) => {
      const fate = side === 'quarry' ? quarryFate(state, pid) : null;
      const known = state.track?.runners.find((runner) => runner.pid === pid)?.fate;
      return !known && (fate === 'escaped' || fate === 'caught') ? [{ pid, fate }] : [];
    });
    return { t: 'chaseoff', ...(fates.length > 0 ? { fates } : {}) };
  };
  const finish = async (encounter: boolean) => {
    if (!(await send('chaseoff', [{ scope: 'all', event: event() }]))) return;
    if (encounter) await end(!!onLoot);
  };
  return (
    <section className="rounded-xl border border-line-gold bg-surface space-y-4 p-4" aria-labelledby="pursuit-decided">
      <div role="status">
        <h3 id="pursuit-decided" className="font-serif text-lg font-semibold text-heading">
          {t.title}
        </h3>
        <p className="text-sm text-fg-secondary">
          {t[decided]} {!isDm && t.waits}
        </p>
      </div>
      <ChaseGroups
        dictionary={dictionary}
        portraits={portraits}
        entries={ends.flatMap((entry) => {
          const combatant = combatantOf(state, entry.pid);
          return combatant ? [{ combatant, end: entry }] : [];
        })}
      />
      {isDm && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" icon="swords" disabled={busy !== null} onClick={() => void finish(false)}>
            {t.fight}
          </Button>
          <Button variant="primary" icon={onLoot ? 'package' : 'flag'} disabled={busy !== null} onClick={() => void finish(true)}>
            {onLoot ? t.distribute : dictionary.chase.end.encounter}
          </Button>
        </div>
      )}
    </section>
  );
}
