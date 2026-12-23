/**
 * Repairs of one carried item line (phase L3): the ways the character can
 * repair it (fitting tool, repair cantrips such as Mending), with check,
 * DC, cost and target stage.
 */
import Icon from '../../base/Icon';
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import type { RepairOption } from '../../../lib/items/care';
import type { MaterialChoice } from '../../../lib/items/materials';
import { formatMessage } from '../../../lib/ui/format';
import type { ItemCare } from '../useItemCare';
import type { RulesLabels } from '../labels';

const optionKey = (option: RepairOption): string => `${option.method}:${option.spell ?? ''}`;

interface RepairDrawerProps {
  line: { ref: string; condition: string } | null;
  care: ItemCare;
  onClose: () => void;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
  stageLabel: (id: string) => string;
  costLabel: (copper: number) => string;
}

export default function RepairDrawer({ line, care, onClose, labels, dictionary, locale, stageLabel, costLabel }: RepairDrawerProps) {
  const t = dictionary.itemConditions;
  const [busy, setBusy] = useState<string | null>(null);
  const options = line ? care.optionsFor(line.ref, line.condition) : [];
  const name = line ? labels.entry('item', line.ref) : '';

  const run = async (option: RepairOption) => {
    if (!line) return;
    setBusy(optionKey(option));
    try {
      await care.repair(line.ref, line.condition, option);
      onClose();
    } catch (err) {
      console.error('[conditions] Repair failed:', err);
    } finally {
      setBusy(null);
    }
  };

  // "3 x Steel Ingot" for carried material, "3 x fine metal" for missing material
  const materialLabel = (material: MaterialChoice) =>
    formatMessage(t.materialPieces, {
      count: material.count,
      material: material.missing ? formatMessage(t.materialGradeKind, { grade: t.materialGrades[material.grade], material: t.materialKinds[material.material] }) : labels.entry('item', material.ref),
    });

  // Repair spells missing from the options get a reason (none known, off, or the item is broken)
  const blocked = line ? care.spellBlocked(line.condition) : null;
  const spellNames = new Intl.ListFormat(locale, { type: 'disjunction' }).format(care.spells.map((spell) => labels.entry('spell', spell.ref)));
  const mendingNote = blocked
    ? blocked.reason === 'off'
      ? t.repairSpellOff
      : blocked.reason === 'unknown'
        ? t.repairSpellUnknown
        : formatMessage(t.repairSpellBroken, { spell: spellNames })
    : null;

  return (
    <DetailDrawer open={line !== null} title={formatMessage(t.repairTitle, { item: name })} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-4 text-sm">
        <Tag variant="gold">{dictionary.ui.houseRule}</Tag>
        <p className="text-fg-secondary">
          {line && `${t.condition}: ${stageLabel(line.condition)}. `}
          {t.repairIntro}
        </p>
        {care.byRequest && <Alert tone="info">{t.repairByRequest}</Alert>}
        {options.length === 0 ? (
          <p className="text-fg-muted">{blocked ? t.repairNoTool : t.repairNone}</p>
        ) : (
          <ul className="space-y-3">
            {options.map((option) => (
              <li key={optionKey(option)} className="space-y-2 rounded-lg border border-line-subtle bg-surface p-3">
                <p className="font-semibold text-fg">
                  {option.method === 'tool' && option.tool ? formatMessage(t.repairTool, { tool: labels.entry('item', option.tool) }) : formatMessage(t.repairSpell, { spell: option.spell ? labels.entry('spell', option.spell) : '' })}
                  {option.touchUp && <span className="font-normal text-fg-muted"> · {t.repairNicks}</span>}
                </p>
                <p className="text-xs text-fg-secondary">
                  {option.method === 'tool' && option.material
                    ? formatMessage(t.repairMaterialHint, {
                        ability: option.ability ? labels.ability(option.ability) : '',
                        bonus: labels.modifier(option.bonus ?? 0),
                        dc: option.dc ?? 0,
                        material: materialLabel(option.material),
                      })
                    : option.method === 'tool'
                    ? formatMessage(option.touchUp ? t.repairNicksToolHint : t.repairToolHint, {
                        ability: option.ability ? labels.ability(option.ability) : '',
                        bonus: labels.modifier(option.bonus ?? 0),
                        dc: option.dc ?? 0,
                        cost: option.cost > 0 ? costLabel(option.cost) : '0',
                      })
                    : option.touchUp
                      ? t.repairNicksSpellHint
                      : formatMessage(option.aboveDefault ? t.repairSpellDecided : t.repairSpellHint, { stage: stageLabel(option.target.id) })}
                </p>
                <p className="text-xs text-fg-muted">{formatMessage(option.touchUp ? t.repairNicksTarget : t.repairTarget, { stage: stageLabel(option.target.id) })}</p>
                {option.material?.missing && <p className="text-xs text-warning">{t.repairMaterialMissing}</p>}
                {option.tried ? (
                  <p className="text-xs text-warning">{t.repairTried}</p>
                ) : (
                  <Button size="sm" variant="secondary" icon="wrench" busy={busy === optionKey(option)} disabled={busy !== null || !!option.material?.missing} onClick={() => void run(option)}>
                    {t.repair}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {mendingNote && (
          <p className="flex items-start gap-2 text-xs text-fg-muted">
            <Icon name="info" className="mt-0.5 shrink-0" />
            {mendingNote}
          </p>
        )}
      </div>
    </DetailDrawer>
  );
}
