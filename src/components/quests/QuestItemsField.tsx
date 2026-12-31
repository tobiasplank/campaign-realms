/** The items of a quest in its editor (plan 20261221_plan_next_stage/07, phase 3b): a row each, changed in a dialog */
import { useState } from 'react';
import Button from '../base/Button';
import PictureRow from '../base/PictureRow';
import type { QuestContext } from './QuestsApp';
import QuestItemDialog, { type GoalOption } from './QuestItemDialog';
import QuestItemPicture from './QuestItemPicture';
import { itemLine } from './questItemLine';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/quests';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { QUEST_ITEM_LIMITS, newQuestItem, type QuestItem, type QuestItemEntry } from '../../lib/quests/questItems';

interface QuestItemsFieldProps {
  value: readonly QuestItemEntry[];
  onChange: (change: (items: QuestItemEntry[]) => QuestItemEntry[]) => void;
  context: QuestContext;
  dictionary: TranslationDictionary;
  options: { value: string; label: string }[];
  goals: readonly GoalOption[];
  stored: readonly QuestItem[] | undefined;
}

export const withItem = (items: readonly QuestItemEntry[], entry: QuestItemEntry): QuestItemEntry[] => (items.some(({ id }) => id === entry.id) ? items.map((item) => (item.id === entry.id ? entry : item)) : [...items, entry]);

export default function QuestItemsField({ value, onChange, context, dictionary, options, goals, stored }: QuestItemsFieldProps) {
  const t = dictionary.quests.items;
  const [open, setOpen] = useState<QuestItemEntry | null>(null);
  const hiddenGoals = new Set(goals.filter(({ hidden }) => hidden).map(({ id }) => id));
  return (
    <>
      {value.length > 0 && (
        <ul className="realm-surface realm-list-rule realm-picture-rows">
          {value.map((entry) => (
            <PictureRow
              key={entry.id}
              picture={<QuestItemPicture itemRef={entry.ref} context={context} />}
              name={`${(entry.need ?? 1) > 1 ? `${entry.need} × ` : ''}${context.itemLabel(entry.ref)}`}
              detail={itemLine(entry, { hidden: hiddenGoals }, stored, context, t)}
              onOpen={() => setOpen(entry)}
            />
          ))}
        </ul>
      )}
      {value.length < QUEST_ITEM_LIMITS.items && (
        <Button variant="ghost" icon="plus" onClick={() => setOpen(newQuestItem(uuidV7(), ''))}>
          {t.add}
        </Button>
      )}
      {open && (
        <QuestItemDialog
          entry={open}
          isNew={!value.some(({ id }) => id === open.id)}
          context={context}
          dictionary={dictionary}
          options={options}
          goals={goals}
          stored={stored}
          onDone={(entry) => {
            onChange((items) => withItem(items, entry));
            setOpen(null);
          }}
          onRemove={() => {
            onChange((items) => items.filter(({ id }) => id !== open.id));
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
