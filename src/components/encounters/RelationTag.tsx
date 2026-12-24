/**
 * How a faction stands to another as a tag with symbol and word (plan
 * 20261221_plan_next_stage/05_pursuits_and_factions.md, phase 1), so it never
 * depends on colour alone.
 */
import Icon, { type IconName } from '../base/Icon';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/encounters';
import type { FactionRelation } from '../../lib/encounters/factions';

const LOOK: Record<FactionRelation, { icon: IconName; variant: 'danger' | 'neutral' | 'success' }> = {
  hostile: { icon: 'swords', variant: 'danger' },
  neutral: { icon: 'minus', variant: 'neutral' },
  allied: { icon: 'handshake', variant: 'success' },
};

export default function RelationTag({ relation, dictionary }: { relation: FactionRelation; dictionary: TranslationDictionary }) {
  return (
    <Tag variant={LOOK[relation].variant}>
      <Icon name={LOOK[relation].icon} />
      {dictionary.encounters.factions.relations[relation]}
    </Tag>
  );
}
