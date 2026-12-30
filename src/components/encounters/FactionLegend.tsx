/**
 * The factions beside a running fight (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): sign, name,
 * how many still stand, and how they stand to the players.
 */
import Icon from '../base/Icon';
import PictureRow from '../base/PictureRow';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { relationOf } from '../../lib/encounters/factions';
import { ownFaction, type EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import FactionBadge from './FactionBadge';
import RelationTag from './RelationTag';
import '../../styles/fight.css';

export default function FactionLegend({ state, dictionary }: { state: EncounterState; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.factions;
  const ours = ownFaction(state);
  return (
    <section className="space-y-3" aria-labelledby="fight-factions">
      <h2 id="fight-factions" className="realm-fight-heading">
        {t.title}
      </h2>
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {state.factions.map((faction) => {
          const members = state.combatants.filter((item) => item.faction?.id === faction.id);
          // One without anybody (the plain opponents, say) waits until somebody joins it
          if (members.length === 0) return null;
          const standing = members.filter((item) => item.health !== 'defeated').length;
          return (
            <PictureRow
              key={faction.id}
              picture={<FactionBadge faction={faction} size="lg" />}
              name={faction.name}
              detail={
                <>
                  {standing === 0 ? t.allDefeated : formatMessage(standing === 1 ? t.inFight.one : t.inFight.many, { count: standing })}
                  {faction.hidden && (
                    <span className="flex items-center gap-1 text-warning">
                      <Icon name="eye-off" />
                      {t.hidden}
                    </span>
                  )}
                </>
              }
              end={ours && faction.id !== ours.id && <RelationTag relation={relationOf(state.relations, ours, faction)} dictionary={dictionary} />}
            />
          );
        })}
      </ul>
    </section>
  );
}
