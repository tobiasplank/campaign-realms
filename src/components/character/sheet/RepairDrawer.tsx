/**
 * Repairs of one carried item line (phase L3): the ways the character can
 * repair it (fitting tool, Mending), with check, DC, cost and target stage.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RepairOption } from '../../../lib/items/care';
import { formatMessage } from '../../../lib/ui/format';
import type { ItemCare } from '../useItemCare';
import type { RulesLabels } from '../labels';

interface RepairDrawerProps {
  line: { ref: string; condition: string } | null;
  care: ItemCare;
  onClose: () => void;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  stageLabel: (id: string) => string;
  costLabel: (copper: number) => string;
}

export default function RepairDrawer({ line, care, onClose, labels, dictionary, stageLabel, costLabel }: RepairDrawerProps) {
  const t = dictionary.itemConditions;
  const [busy, setBusy] = useState<string | null>(null);
  const options = line ? care.optionsFor(line.ref, line.condition) : [];
  const name = line ? labels.entry('item', line.ref) : '';

  const run = async (option: RepairOption) => {
    if (!line) return;
    setBusy(option.method);
    try {
      await care.repair(line.ref, line.condition, option);
      onClose();
    } catch (err) {
      console.error('[conditions] Repair failed:', err);
    } finally {
      setBusy(null);
    }
  };

  return (
    <DetailDrawer open={line !== null} title={formatMessage(t.repairTitle, { item: name })} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-4 text-sm">
        <p className="text-fg-secondary">
          {line && `${t.condition}: ${stageLabel(line.condition)}. `}
          {t.repairIntro}
        </p>
        {care.byRequest && <Alert tone="info">{t.repairByRequest}</Alert>}
        {options.length === 0 ? (
          <p className="text-fg-muted">{t.repairNone}</p>
        ) : (
          <ul className="space-y-3">
            {options.map((option) => (
              <li key={option.method} className="space-y-2 rounded-lg border border-line-subtle bg-surface p-3">
                <p className="font-semibold text-fg">
                  {option.method === 'tool' && option.tool ? formatMessage(t.repairTool, { tool: labels.entry('item', option.tool) }) : t.repairSpell}
                </p>
                <p className="text-xs text-fg-secondary">
                  {option.method === 'tool'
                    ? formatMessage(t.repairToolHint, {
                        ability: option.ability ? labels.ability(option.ability) : '',
                        bonus: labels.modifier(option.bonus ?? 0),
                        dc: option.dc ?? 0,
                        cost: option.cost > 0 ? costLabel(option.cost) : '0',
                      })
                    : formatMessage(t.repairSpellHint, { stage: stageLabel(option.target.id) })}
                </p>
                <p className="text-xs text-fg-muted">{formatMessage(t.repairTarget, { stage: stageLabel(option.target.id) })}</p>
                {option.tried ? (
                  <p className="text-xs text-warning">{t.repairTried}</p>
                ) : (
                  <Button size="sm" variant="secondary" icon="wrench" busy={busy === option.method} disabled={busy !== null} onClick={() => void run(option)}>
                    {t.repair}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </DetailDrawer>
  );
}
