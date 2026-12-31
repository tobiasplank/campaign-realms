/**
 * One item of a quest (plan 20261221_plan_next_stage/07, phase 3b): what it is
 * for, how many, what players see of it, and whether the app asks before it is
 * sold. Opened from the editor and from the page of the quest.
 */
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import ComboboxField from '../base/ComboboxField';
import ConfirmButton from '../base/ConfirmButton';
import Dialog from '../base/Dialog';
import NumberStepper from '../base/NumberStepper';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import type { QuestContext } from './QuestsApp';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/quests';
import { QUEST_ITEM_LIMITS, QUEST_ITEM_USES, hiddenBecause, newQuestItem, type QuestItem, type QuestItemEntry } from '../../lib/quests/questItems';
import { parseContentRef } from '../../lib/srd/content';
import '../../styles/campaign.css';

const SHOWS = ['all', 'item', 'none'] as const;
type Shows = (typeof SHOWS)[number];

export interface GoalOption {
  id: string;
  text: string;
  hidden: boolean;
}

interface QuestItemDialogProps {
  entry: QuestItemEntry;
  isNew: boolean;
  context: QuestContext;
  dictionary: TranslationDictionary;
  /** What can be picked; an item switched off in the campaign only where the quest has it already */
  options: { value: string; label: string }[];
  goals: readonly GoalOption[];
  /** Lines the quest names on the server */
  stored: readonly QuestItem[] | undefined;
  busy?: boolean;
  onDone: (entry: QuestItemEntry) => void;
  onRemove: () => void;
  onClose: () => void;
}

export default function QuestItemDialog({ entry, isNew, context, dictionary, options, goals, stored, busy = false, onDone, onRemove, onClose }: QuestItemDialogProps) {
  const t = dictionary.quests.items;
  const f = t.form;
  const [draft, setDraft] = useState(entry);
  const update = (change: Partial<QuestItemEntry>) => setDraft((current) => ({ ...current, ...change }));
  const shows: Shows = draft.hidden ? 'none' : draft.secretNeed ? 'item' : 'all';
  const items = useMemo(() => (!entry.ref || options.some(({ value }) => value === entry.ref) ? options : [...options, { value: entry.ref, label: context.itemLabel(entry.ref) }]), [options, entry.ref, context]);
  const closed = draft.ref ? hiddenBecause(draft, { hidden: new Set(goals.filter(({ hidden }) => hidden).map(({ id }) => id)) }, stored, context.itemVisibility) : null;
  const pick = (ref: string) => update(ref && ref !== draft.ref ? { ref, keep: newQuestItem(draft.id, ref).keep } : { ref });
  const ordinary = parseContentRef(draft.ref)?.source === 'srd';
  return createPortal(
    <Dialog
      open
      title={f.addTitle}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      unsaved={JSON.stringify(draft) !== JSON.stringify(entry)}
      footer={
        <>
          {!isNew && (
            <ConfirmButton confirmLabel={f.removeSure} onConfirm={onRemove} tone="danger-hover" size="md" className="mr-auto" disabled={busy}>
              {f.remove}
            </ConfirmButton>
          )}
          <Button variant="ghost" onClick={onClose}>
            {dictionary.quests.form.cancel}
          </Button>
          <Button variant="primary" disabled={!draft.ref} busy={busy} onClick={() => onDone(draft)}>
            {f.apply}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <ComboboxField
          single
          label={f.item}
          searchLabel={f.item}
          placeholder={dictionary.quests.form.pickItem}
          options={items}
          value={draft.ref ? [draft.ref] : []}
          onChange={(refs) => pick(refs[0] ?? '')}
          clearLabel={dictionary.ui.clearSearch}
          noMatches={dictionary.ui.noMatches}
          hint={ordinary ? f.ordinary : undefined}
        />
        <div className="space-y-2">
          <p className="realm-field-label" aria-hidden="true">
            {f.use}
          </p>
          <SegmentedControl className="realm-segmented--fill" label={f.use} value={draft.use} onChange={(use) => update({ use })} options={QUEST_ITEM_USES.map((value) => ({ value, label: t.uses[value] }))} />
        </div>
        <div className="space-y-2">
          <p className="realm-field-label" aria-hidden="true">
            {f.need}
          </p>
          <NumberStepper typeable value={draft.need ?? 1} min={1} max={QUEST_ITEM_LIMITS.need} onChange={(need) => update({ need })} label={f.need} decreaseLabel={f.fewer} increaseLabel={f.more} />
        </div>
        {goals.length > 0 && (
          <SelectField label={f.objective} value={draft.objective ?? ''} onChange={(id) => update({ objective: id || null })} options={[{ value: '', label: f.noObjective }, ...goals.map(({ id, text }) => ({ value: id, label: text }))]} />
        )}
        <ChoiceRows
          label={f.shown}
          value={shows}
          onChange={(value) => update({ hidden: value === 'none', secretNeed: value === 'item' || (value === 'none' && draft.secretNeed) })}
          options={SHOWS.map((value) => ({ value, label: f.shows[value], detail: f.showHints[value] }))}
        />
        {(closed === 'objective' || closed === 'item') && <p className="text-fg-secondary">{closed === 'objective' ? f.untilObjective : f.untilKnown}</p>}
        {draft.hidden ? <p className="text-fg-secondary">{f.noWarning}</p> : <Toggle label={f.warn} description={f.warnHint} checked={draft.keep} onChange={(keep) => update({ keep })} />}
      </div>
    </Dialog>,
    document.body,
  );
}
