/**
 * Head of a faction's line-up in the lobby (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1): sign, name
 * and how it stands to the players. DM roles see hidden ones marked.
 */
import Icon from '../base/Icon';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import { relationOf } from '../../lib/encounters/factions';
import type { LobbySection } from '../../lib/encounters/lobby';
import { ownFaction, type EncounterState } from '../../lib/encounters/state';
import FactionBadge from './FactionBadge';
import RelationTag from './RelationTag';
import '../../styles/factions.css';

export default function FactionHeading({ section, state, dictionary }: { section: LobbySection; state: EncounterState; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters.factions;
  const { faction } = section;
  const ours = ownFaction(state);
  return (
    <h4 className="realm-faction-lineup flex flex-wrap items-center gap-2 pb-1.5" data-faction-tone={faction?.tone ?? 'none'}>
      {faction ? <FactionBadge faction={faction} /> : section.unknown && <Icon name="circle-help" className="text-fg-muted" />}
      <span className="break-words font-serif text-lg font-semibold text-heading">{faction ? faction.name : section.unknown ? t.unknown : dictionary.encounters.sides[section.side]}</span>
      {faction && ours && faction.id !== ours.id && <RelationTag relation={relationOf(state.relations, ours, faction)} dictionary={dictionary} />}
      {faction?.hidden && (
        <Tag variant="warning">
          <Icon name="eye-off" />
          {t.hidden}
        </Tag>
      )}
    </h4>
  );
}
