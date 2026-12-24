/**
 * Targets of an action in a fight with factions (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1), grouped by
 * how they stand to whoever acts; what players can't place yet comes last.
 */
import type { ComponentProps } from 'react';
import Icon from '../base/Icon';
import Tag from '../base/Tag';
import '../../i18n/parts/encounters';
import { FACTION_RELATIONS } from '../../lib/encounters/factions';
import { isUnknown, relationBetween, type Combatant, type EncounterState } from '../../lib/encounters/state';
import RelationTag from './RelationTag';
import TargetPicker from './TargetPicker';

interface FactionTargetsProps extends Omit<ComponentProps<typeof TargetPicker>, 'label'> {
  state: EncounterState;
  actor: Combatant;
}

export default function FactionTargets({ state, actor, pool, ...picker }: FactionTargetsProps) {
  const t = picker.dictionary.encounters.factions;
  const unknown = pool.filter(isUnknown);
  return (
    <div className="space-y-3">
      {FACTION_RELATIONS.map((relation) => {
        const items = pool.filter((item) => !isUnknown(item) && relationBetween(state, actor, item) === relation);
        if (items.length === 0) return null;
        const names = [...new Set(items.flatMap((item) => (item.faction ? [item.faction.name] : [])))].join(', ');
        return (
          <div key={relation} className="space-y-2">
            <p className="flex flex-wrap items-center gap-2 text-xs text-fg-secondary">
              <RelationTag relation={relation} dictionary={picker.dictionary} />
              {names}
            </p>
            <TargetPicker {...picker} pool={items} label={names ? `${t.relations[relation]}: ${names}` : t.relations[relation]} />
          </div>
        );
      })}
      {unknown.length > 0 && (
        <div className="space-y-2">
          <Tag>
            <Icon name="circle-help" />
            {t.unknown}
          </Tag>
          <TargetPicker {...picker} pool={unknown} label={t.unknown} />
        </div>
      )}
    </div>
  );
}
