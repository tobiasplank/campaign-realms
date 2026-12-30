/** One discount or surcharge of a shop in a dialog of its own (redesign of the shop's form) */
import { useState } from 'react';
import NumberField from '../base/NumberField';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import TextField from '../base/TextField';
import '../../i18n/parts/shops';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { SHOP_CATEGORIES, SHOP_LIMITS, type AdjustmentTarget } from '../../lib/shops/shop';
import { ItemPick, RowDialog, type RowDialogProps } from './StockDialog';
import type { AdjustmentRow } from './editorRows';

const KINDS: readonly AdjustmentTarget['kind'][] = ['category', 'item', 'party', 'character'];

export default function AdjustmentDialog({ row, isNew, context, dictionary, onDone, onClose }: RowDialogProps<AdjustmentRow>) {
  const f = dictionary.shops.form;
  const [draft, setDraft] = useState(row);
  const [isDiscount, setDiscount] = useState((row.percent ?? -1) < 0);
  const update = (change: Partial<AdjustmentRow>) => setDraft((current) => ({ ...current, ...change }));
  const amount = draft.percent === null ? null : Math.abs(draft.percent);
  const signed = (value: number | null, discount: boolean) => (value === null ? null : discount ? -value : value);
  const list = draft.kind === 'party' ? context.parties : context.characters;
  const people = [{ value: '', label: f.pickWho }, ...list.map((entry) => ({ value: entry.id, label: entry.name })), ...(draft.value && !list.some((entry) => entry.id === draft.value) ? [{ value: draft.value, label: dictionary.shops.unknown }] : [])];
  return (
    <RowDialog title={isNew ? f.addAdjustment : f.adjustment} label={isNew ? f.add : f.apply} disabled={!draft.value || !draft.percent} dictionary={dictionary} onDone={() => onDone(draft)} onClose={onClose}>
      <SegmentedControl
        label={f.adjustment}
        value={isDiscount ? 'less' : 'more'}
        onChange={(value) => {
          setDiscount(value === 'less');
          update({ percent: signed(amount, value === 'less') });
        }}
        options={[
          { value: 'less', label: f.discount },
          { value: 'more', label: f.surcharge },
        ]}
      />
      <NumberField label={f.percent} value={amount} onChange={(percent) => update({ percent: signed(percent, isDiscount) })} min={0} max={isDiscount ? -SHOP_LIMITS.adjustment.min : SHOP_LIMITS.adjustment.max} />
      <SelectField label={f.target} value={draft.kind} onChange={(kind: AdjustmentTarget['kind']) => update({ kind, value: kind === 'category' ? SHOP_CATEGORIES[0] : '' })} options={KINDS.map((kind) => ({ value: kind, label: f.targets[kind] }))} />
      {draft.kind === 'item' ? (
        <ItemPick label={f.targetValue} value={draft.value} onPick={(value) => update({ value })} context={context} dictionary={dictionary} />
      ) : (
        <SelectField
          label={f.targetValue}
          value={draft.value}
          onChange={(value) => update({ value })}
          options={draft.kind === 'category' ? SHOP_CATEGORIES.map((category) => ({ value: category, label: dictionary.shops.categories[category] })) : people}
          hint={(draft.kind === 'character' && playersUnread()) || undefined}
        />
      )}
      <TextField label={f.note} value={draft.note} onChange={(note) => update({ note })} maxLength={SHOP_LIMITS.note} hint={f.noteHint} />
    </RowDialog>
  );
}
