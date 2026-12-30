/**
 * DM roles set the condition stage of held items directly (plan
 * 20261217_plan_item_quality_and_shop_services, Q1 follow-up): pieces of one
 * line move to any stage, quality stages included, as one DM entry of the
 * ledger (`changeCondition` with `stageShift`). Opens in the item's window
 * on the DM's playable sheet, only while item conditions are on.
 */
import { useId, useState } from 'react';
import Button from '../../base/Button';
import NumberStepper from '../../base/NumberStepper';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import { stageName, type ConditionStage } from '../../../lib/items/conditions';
import { stageShift } from '../../../lib/items/care';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';
import WayList from './WayList';
import '../../../styles/sheet.css';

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
  const heading = useId();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => {
    const stage = stages.find((entry) => entry.id === id);
    return stage ? stageName(stage, t.stages) : id;
  };
  const e = dictionary.characters.equipment;
  const pieces = Math.min(held, count);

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

  if (!open) {
    return (
      <Button className="w-full" icon="wrench" aria-expanded={false} onClick={() => setOpen(true)}>
        {t.setTitle}
      </Button>
    );
  }
  return (
    <section className="space-y-3">
      <h3 id={heading} className="realm-sheet-title flex flex-wrap items-center gap-2">
        {t.setTitle}
        <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
      </h3>
      <p className="text-2xs text-fg-secondary">{t.setHint}</p>
      <WayList
        labelledBy={heading}
        value={to}
        onChange={setTo}
        ways={stages.map((stage) => ({ value: stage.id, label: stageName(stage, t.stages), detail: [stage.id === from ? t.repairNow : null, stage.unusable ? t.stageUnusable : null].filter(Boolean).join(' · ') }))}
      />
      {held > 1 && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold">{t.setCount}</span>
          <NumberStepper label={t.setCount} value={pieces} min={1} max={held} onChange={setCount} decreaseLabel={e.countLess} increaseLabel={e.countMore} />
        </div>
      )}
      <Button variant="primary" fullWidth busy={busy} disabled={to === from} onClick={() => void apply()}>
        {t.setApply}
      </Button>
    </section>
  );
}
