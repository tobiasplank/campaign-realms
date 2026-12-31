/**
 * The sign on an item that belongs to a quest, in the inventory and in the
 * party's chest (plan 20261221_plan_next_stage/07, phase 3b). Takes the text
 * size of where it stands.
 */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/questMarks';
import { formatMessage } from '../../lib/ui/format';

export default function QuestSign({ quest, dictionary }: { quest: string; dictionary: TranslationDictionary }) {
  return (
    <span className="flex gap-1.5 leading-snug text-gold">
      <Icon name="area-quests" className="mt-px size-4 shrink-0" />
      <span className="min-w-0 break-words">{formatMessage(dictionary.questMarks.belongs, { quest })}</span>
    </span>
  );
}
