/** What an item is for in a quest, and for DM roles why players don't see it (plan 07, phase 3b) */
import type { QuestContext } from './QuestsApp';
import type { TranslationDictionary } from '../../i18n/en';
import { hiddenBecause, type QuestItem, type QuestItemEntry, type QuestObjectiveIds } from '../../lib/quests/questItems';
import { formatMessage } from '../../lib/ui/format';

export function itemLine(entry: QuestItemEntry, goals: Pick<QuestObjectiveIds, 'hidden'>, stored: readonly QuestItem[] | undefined, context: Pick<QuestContext, 'itemVisibility'>, t: TranslationDictionary['quests']['items']): string {
  const use = t.uses[entry.use];
  const why = hiddenBecause(entry, goals, stored, context.itemVisibility);
  return why ? formatMessage(t.hiddenBy[why], { use }) : entry.secretNeed ? formatMessage(t.secretNeed, { use }) : use;
}
