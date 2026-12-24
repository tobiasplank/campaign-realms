/**
 * The factions beside a running fight (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): sign, name,
 * how many still stand, and how they stand to the players.
 */
import Icon from '../base/Icon';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { relationOf } from '../../lib/encounters/factions';
import { ownFaction, type EncounterState } from '../../lib/encounters/state';
import { formatMessage } from '../../lib/ui/format';
import FactionBadge from './FactionBadge';
import RelationTag from './RelationTag';

export default function FactionLegend({ state, dictionary }: { state: EncounterState; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.factions;
  const ours = ownFaction(state);
  return (
    <section className="space-y-3 rounded-xl border border-line-subtle realm-surface p-3" aria-label={t.title}>
      <h2 className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.title}</h2>
      <ul className="space-y-3">
        {state.factions.map((faction) => {
          const members = state.combatants.filter((item) => item.faction?.id === faction.id);
          // One without anybody (the plain opponents, say) waits until somebody joins it
          if (members.length === 0) return null;
          const standing = members.filter((item) => item.health !== 'defeated').length;
          return (
            <li key={faction.id} className="flex flex-wrap items-center gap-2.5">
              <FactionBadge faction={faction} />
              <span className="min-w-28 flex-1">
                <span className="block break-words text-sm font-semibold text-fg">{faction.name}</span>
                <span className="block text-2xs text-fg-muted">{standing === 0 ? t.allDefeated : formatMessage(standing === 1 ? t.inFight.one : t.inFight.many, { count: standing })}</span>
              </span>
              <span className="flex flex-col items-end gap-1">
                {ours && faction.id !== ours.id && <RelationTag relation={relationOf(state.relations, ours, faction)} dictionary={dictionary} />}
                {faction.hidden && (
                  <Tag variant="warning">
                    <Icon name="eye-off" />
                    {t.hidden}
                  </Tag>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
