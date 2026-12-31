/** One line of a shop's stock in a dialog of its own (redesign of the shop's form) */
import { useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Button from '../base/Button';
import ComboboxField from '../base/ComboboxField';
import Dialog from '../base/Dialog';
import NumberField from '../base/NumberField';
import SelectField from '../base/SelectField';
import Toggle from '../base/Toggle';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import { stageName } from '../../lib/items/conditions';
import { SHOP_LIMITS } from '../../lib/shops/shop';
import type { ShopContext } from './context';
import type { StockRow } from './editorRows';

export interface RowDialogProps<T> {
  row: T;
  isNew: boolean;
  context: ShopContext;
  dictionary: TranslationDictionary;
  onDone: (row: T) => void;
  onClose: () => void;
}

/** About 500 items: a searchable pick instead of a select */
export function ItemPick({ label, value, onPick, context, dictionary }: { label: string; value: string; onPick: (ref: string) => void; context: ShopContext; dictionary: TranslationDictionary }) {
  const options = useMemo(() => {
    const all = context.items.map((item) => ({ value: item.ref, label: item.label }));
    return !value || all.some((option) => option.value === value) ? all : [...all, { value, label: context.itemLabel(value) }];
  }, [context, value]);
  return <ComboboxField single label={label} searchLabel={label} placeholder={dictionary.shops.form.pickItem} options={options} value={value ? [value] : []} onChange={(refs) => onPick(refs[0] ?? '')} clearLabel={dictionary.ui.clearSearch} noMatches={dictionary.ui.noMatches} />;
}

/** Outside the form of the shop, which Enter in a field would send */
export function RowDialog({ title, label, disabled, dictionary, onDone, onClose, children }: { title: string; label: string; disabled: boolean; dictionary: TranslationDictionary; onDone: () => void; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <Dialog
      open
      title={title}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            {dictionary.shops.form.cancel}
          </Button>
          <Button type="button" variant="primary" disabled={disabled} onClick={onDone}>
            {label}
          </Button>
        </>
      }
    >
      <div className="space-y-5">{children}</div>
    </Dialog>,
    document.body,
  );
}

export default function StockDialog({ row, isNew, context, dictionary, onDone, onClose }: RowDialogProps<StockRow>) {
  const t = dictionary.shops;
  const f = t.form;
  const [draft, setDraft] = useState(row);
  const update = (change: Partial<StockRow>) => setDraft((current) => ({ ...current, ...change }));
  return (
    <RowDialog title={isNew ? f.addStock : f.stockLine} label={isNew ? f.add : f.apply} disabled={!draft.ref} dictionary={dictionary} onDone={() => onDone(draft)} onClose={onClose}>
      <ItemPick label={f.item} value={draft.ref} onPick={(ref) => update({ ref })} context={context} dictionary={dictionary} />
      {context.stages.length > 0 && (
        <SelectField label={f.condition} value={draft.condition} onChange={(condition) => update({ condition })} options={[{ value: '', label: f.noCondition }, ...context.stages.map((stage) => ({ value: stage.id, label: stageName(stage, dictionary.itemConditions.stages) }))]} />
      )}
      <Toggle label={t.unlimited} description={f.unlimitedHint} checked={draft.unlimited} onChange={(unlimited) => update({ unlimited, quantity: draft.quantity ?? 1 })} />
      {!draft.unlimited && (
        <div className="grid grid-cols-2 items-start gap-4">
          <NumberField label={f.quantity} value={draft.quantity} onChange={(quantity) => update({ quantity })} min={0} max={SHOP_LIMITS.quantity} optional />
          <NumberField label={f.baseQuantity} value={draft.base} onChange={(base) => update({ base })} min={0} max={SHOP_LIMITS.quantity} optional hint={f.baseHint} />
        </div>
      )}
      <NumberField label={f.ownPrice} value={draft.priceGp} onChange={(priceGp) => update({ priceGp })} min={0} max={SHOP_LIMITS.price / 100} step={0.01} optional hint={f.ownPriceHint} />
    </RowDialog>
  );
}
