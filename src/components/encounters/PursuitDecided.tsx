/**
 * A pursuit nobody runs in any more on one side (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule): how it stands for everyone, and for DM roles the ways on;
 * `onFight` asks who fights.
 */
import type { ReactNode } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import { chaseEnding, trackEnds } from '../../lib/encounters/pursuitState';
import Button from '../base/Button';
import ChaseGroups from './ChaseGroups';
import type { Fight } from './fightActions';
import { combatantOf } from './useFight';
import '../../styles/fight.css';

export default function PursuitDecided({ fight, decided, aside, onFight }: { fight: Fight; decided: 'quarry' | 'pursuers'; aside: ReactNode; onFight: () => void }) {
  const { dictionary, state, isDm, busy, portraits, onLoot, endPursuit } = fight;
  const t = dictionary.chase.result;
  const ends = trackEnds(state);
  const finish = () => endPursuit(chaseEnding(state), onLoot ? 'loot' : 'end');
  return (
    <div className="realm-chase-columns">
    <section aria-labelledby="pursuit-decided">
      <div role="status">
        <h3 id="pursuit-decided" className="realm-fight-heading">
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
        <div className="realm-chase-actions">
          <Button variant="primary" icon={onLoot ? 'package' : 'flag'} disabled={busy !== null} onClick={() => void finish()}>
            {onLoot ? t.distribute : dictionary.chase.end.pursuit}
          </Button>
          <Button icon="swords" disabled={busy !== null} onClick={onFight}>
            {t.fight}
          </Button>
        </div>
      )}
    </section>
    <div>{aside}</div>
    </div>
  );
}
