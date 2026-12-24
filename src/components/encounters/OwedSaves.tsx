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

export default function OwedSaves({ fight }: { fight: Fight }) {
  const { dictionary, isDm, busy, state, mine, nameOf, send, owedSaves, owedMonsterSaves, saveEvent } = fight;
  const abilities = dictionary.rules.abilities;
  const savesHere = owedSaves.filter((record) => {
    const target = combatantOf(state, record.target);
    return target?.kind === 'pc' && (isDm || mine(target));
  });
  if (savesHere.length === 0 && !(isDm && owedMonsterSaves.length > 0)) return null;
  return (
    <section className="space-y-2 rounded-lg border border-line-gold bg-surface-sunken p-3" aria-label={dictionary.encounters.attack.save.roll}>
      {isDm && owedMonsterSaves.length > 0 && (
        <Button size="sm" variant="primary" icon="dices" busy={busy === 'saves'} disabled={busy !== null} onClick={() => void send('saves', owedMonsterSaves.map(saveEvent))}>
          {formatMessage(dictionary.encounters.attack.save.rollMonsters, { count: owedMonsterSaves.length })}
        </Button>
      )}
      {savesHere.map((record) => (
        <div key={`${record.seq}:${record.target}`} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 text-fg">
            {formatMessage(dictionary.encounters.attack.save.prompt, { name: nameOf(record.target), ability: abilities[record.save!.ability], action: record.name })}
          </span>
          <Button size="sm" variant={isDm ? 'secondary' : 'primary'} icon="dices" busy={busy === `save:${record.seq}:${record.target}`} disabled={busy !== null} onClick={() => void send(`save:${record.seq}:${record.target}`, [saveEvent(record)])}>
            {dictionary.encounters.attack.save.roll}
          </Button>
        </div>
      ))}
    </section>
  );
}
