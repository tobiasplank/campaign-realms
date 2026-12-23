/**
 * DM roles set the condition stage of held items directly (plan
 * 20261217_plan_item_quality_and_shop_services, Q1 follow-up): pieces of one
 * line move to any stage, quality stages included, as one DM entry of the
 * ledger (`changeCondition` with `stageShift`). Shown in the item details
 * of the DM's playable sheet, only while item conditions are on.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import { stageName, type ConditionStage } from '../../../lib/items/conditions';
import { stageShift } from '../../../lib/items/care';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';

interface ConditionSetPanelProps {
  itemRef: string;
  itemName: string;
  /** The line's stage (the default stage for lines without one) */
  from: string;
  /** Pieces held at that stage */
  held: number;
  stages: readonly ConditionStage[];
  ledger: InventoryLedgerView;
  dictionary: TranslationDictionary;
  onDone: () => void;
}

export default function ConditionSetPanel({ itemRef, itemName, from, held, stages, ledger, dictionary, onDone }: ConditionSetPanelProps) {
  const t = dictionary.itemConditions;
  const [to, setTo] = useState(from);
  const [count, setCount] = useState<number | null>(1);
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => {
    const stage = stages.find((entry) => entry.id === id);
    return stage ? stageName(stage, t.stages) : id;
  };
  const pieces = Math.min(held, Math.max(1, count ?? 1));

  const apply = async () => {
    setBusy(true);
    try {
      await ledger.changeCondition(stageShift(itemRef, from, to, pieces), {}, 'wear', '');
      showToast(formatMessage(t.setDone, { item: itemName, stage: nameOf(to) }), 'success');
      onDone();
    } catch (err) {
      console.error('[conditions] Setting the condition failed:', err);
      showToast(t.setFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-md border border-line-subtle bg-surface-sunken p-3" aria-labelledby={`set-condition-${itemRef}`}>
      <h3 id={`set-condition-${itemRef}`} className="flex flex-wrap items-center gap-2 text-sm font-semibold text-heading">
        {t.setTitle}
        <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
      </h3>
      <p className="text-2xs text-fg-muted">{t.setHint}</p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem] sm:items-end">
        <SelectField label={t.setStage} value={to} onChange={setTo} options={stages.map((stage) => ({ value: stage.id, label: stageName(stage, t.stages) }))} />
        {held > 1 && <NumberField label={t.setCount} value={count} onChange={setCount} min={1} max={held} />}
      </div>
      <Button variant="secondary" size="sm" icon="wrench" busy={busy} disabled={to === from} onClick={() => void apply()}>
        {t.setApply}
      </Button>
    </section>
  );
}
