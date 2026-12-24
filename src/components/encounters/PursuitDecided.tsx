/**
 * A pursuit nobody runs in any more on one side (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): how it stands for everyone, and for DM roles the ways on;
 * `onFight` asks who fights.
 */
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import { chaseEnding, trackEnds } from '../../lib/encounters/pursuitState';
import Button from '../base/Button';
import ChaseGroups from './ChaseGroups';
import type { Fight } from './fightActions';
import { combatantOf } from './useFight';
import '../../styles/chase.css';

export default function PursuitDecided({ fight, decided, onFight }: { fight: Fight; decided: 'quarry' | 'pursuers'; onFight: () => void }) {
  const { dictionary, state, isDm, busy, portraits, onLoot, send, end } = fight;
  const t = dictionary.chase.result;
  const ends = trackEnds(state);
  const finish = async () => {
    if (!(await send('chaseoff', [{ scope: 'all', event: chaseEnding(state) }]))) return;
    await end(!!onLoot);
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
          <Button variant="secondary" icon="swords" disabled={busy !== null} onClick={onFight}>
            {t.fight}
          </Button>
          <Button variant="primary" icon={onLoot ? 'package' : 'flag'} disabled={busy !== null} onClick={() => void finish()}>
            {onLoot ? t.distribute : dictionary.chase.end.pursuit}
          </Button>
        </div>
      )}
    </section>
  );
}
