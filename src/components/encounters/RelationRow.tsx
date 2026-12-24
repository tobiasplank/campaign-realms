/**
 * One relation to choose (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1), in the
 * wizard and in the dialog of a running fight: signs, names and the three
 * relations.
 */
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { FACTION_RELATIONS, type FactionRelation } from '../../lib/encounters/factions';
import FactionBadge from './FactionBadge';
import type { ComponentProps } from 'react';

interface RelationRowProps {
  /** Shown signs: the other faction, or both */
  factions: ComponentProps<typeof FactionBadge>['faction'][];
  text: string;
  /** Accessible name of the choice */
  label: string;
  value: FactionRelation;
  onChange: (relation: FactionRelation) => void;
  dictionary: TranslationDictionary;
}

export default function RelationRow({ factions, text, label, value, onChange, dictionary }: RelationRowProps) {
  const names = dictionary.encounters.factions.relations;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <span className="flex min-w-40 flex-1 items-center gap-2">
        {factions.map((faction, index) => (
          <FactionBadge key={index} faction={faction} />
        ))}
        <span className="min-w-0 break-words text-sm font-semibold text-fg">{text}</span>
      </span>
      <SegmentedControl label={label} value={value} options={FACTION_RELATIONS.map((relation) => ({ value: relation, label: names[relation] }))} onChange={onChange} />
    </div>
  );
}
