/**
 * The sign on an item a quest protects, in the inventory and in the
 * party's chest (plan 20261221_plan_next_stage/07, phase 3b). Takes the text
 * size of where it stands.
 */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/questMarks';
import type { QuestSignMark } from '../../lib/quests/questItems';
import { formatMessage } from '../../lib/ui/format';

export default function QuestSign({ quest, dictionary }: { quest: Pick<QuestSignMark, 'title' | 'needed'>; dictionary: TranslationDictionary }) {
  return (
    <span className="flex gap-1.5 leading-snug text-gold">
      <Icon name="area-quests" className="mt-px size-4 shrink-0" />
      <span className="min-w-0 break-words">{formatMessage(quest.needed ? dictionary.questMarks.needed : dictionary.questMarks.belongs, { quest: quest.title })}</span>
    </span>
  );
}
