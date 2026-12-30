/**
 * Saving throws a save action still waits for (phase E5; split from
 * EncounterRun.tsx, fix plan documentation/20261223_audit_2a_fixplan.md, S9):
 * players roll for their characters, DM roles for every creature at once and
 * for characters one by one.
 */
import Button from '../base/Button';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { formatMessage } from '../../lib/ui/format';
import type { Fight } from './fightActions';
import { combatantOf } from './useFight';
import '../../styles/fight.css';

export default function OwedSaves({ fight }: { fight: Fight }) {
  const { dictionary, isDm, busy, state, mine, say, send, owedSaves, owedMonsterSaves, saveEvent } = fight;
  const abilities = dictionary.rules.abilities;
  const savesHere = owedSaves.filter((record) => {
    const target = combatantOf(state, record.target);
    return target?.kind === 'pc' && (isDm || mine(target));
  });
  if (savesHere.length === 0 && !(isDm && owedMonsterSaves.length > 0)) return null;
  return (
    <section className="space-y-3" aria-label={dictionary.encounters.attack.save.roll}>
      {isDm && owedMonsterSaves.length > 0 && (
        <Button variant="primary" className="mx-auto flex w-full max-w-md" icon="dices" busy={busy === 'saves'} disabled={busy !== null} onClick={() => void send('saves', owedMonsterSaves.map(saveEvent))}>
          {formatMessage(dictionary.encounters.attack.save.rollMonsters, { count: owedMonsterSaves.length })}
        </Button>
      )}
      {savesHere.length > 0 && (
      <ul className="realm-surface realm-list-rule realm-fight-states">
      {savesHere.map((record) => (
        <li key={`${record.seq}:${record.target}`} className="flex-wrap">
          <span className="min-w-40 flex-1">
            {say(dictionary.encounters.attack.save.prompt, { name: record.target }, { ability: abilities[record.save!.ability], action: record.name })}
          </span>
          <Button variant={isDm ? undefined : 'primary'} icon="dices" busy={busy === `save:${record.seq}:${record.target}`} disabled={busy !== null} onClick={() => void send(`save:${record.seq}:${record.target}`, [saveEvent(record)])}>
            {dictionary.encounters.attack.save.roll}
          </Button>
        </li>
      ))}
      </ul>
      )}
    </section>
  );
}
