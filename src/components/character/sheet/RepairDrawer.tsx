/**
 * Repair of one carried item line (phase L3; redesign, stage 6): the ways
 * the character can repair it (fitting tool, repair cantrips such as
 * Mending) to choose from, each with check, DC and cost, then what a
 * success makes of the item. One button tries the chosen way.
 */
import { useId, useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import { formatPurse } from '../../campaign/currency/labels';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/items';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import { copperToCoins } from '../../../lib/campaign/inventory';
import type { RepairOption } from '../../../lib/items/care';
import { stageName } from '../../../lib/items/conditions';
import type { MaterialChoice } from '../../../lib/items/materials';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../labels';
import type { ItemCare } from '../useItemCare';
import StatFacts from './StatFacts';
import WayList from './WayList';
import '../../../styles/sheet.css';

const optionKey = (option: RepairOption): string => `${option.method}:${option.spell ?? ''}`;
const usable = (option: RepairOption): boolean => !option.tried && !option.material?.missing;

interface RepairDrawerProps {
  line: { ref: string; condition: string };
  picture?: ReactNode;
  care: ItemCare;
  book: CurrencyBook;
  onClose: () => void;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  locale: string;
}

export default function RepairDrawer({ line, picture, care, book, onClose, labels, dictionary, locale }: RepairDrawerProps) {
  const t = dictionary.itemConditions;
  const heading = useId();
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const options = care.optionsFor(line.ref, line.condition);
  const chosen = options.find((option) => optionKey(option) === picked && usable(option)) ?? options.find(usable) ?? null;
  const stageLabel = (id: string) => {
    const stage = care.stages.find((entry) => entry.id === id);
    return stage ? stageName(stage, t.stages) : id;
  };

  const run = async (option: RepairOption) => {
    setBusy(true);
    try {
      await care.repair(line.ref, line.condition, option);
      onClose();
    } catch (err) {
      console.error('[conditions] Repair failed:', err);
    } finally {
      setBusy(false);
    }
  };

  // "3 x Steel Ingot" for carried material, "3 x fine metal" for missing material
  const materialLabel = (material: MaterialChoice) =>
    formatMessage(t.materialPieces, {
      count: material.count,
      material: material.missing ? formatMessage(t.materialGradeKind, { grade: t.materialGrades[material.grade], material: t.materialKinds[material.material] }) : labels.entry('item', material.ref),
    });
  const detailOf = (option: RepairOption): string => {
    if (option.method === 'spell') return option.touchUp ? t.repairNicksSpellHint : formatMessage(option.aboveDefault ? t.repairSpellDecided : t.repairSpellHint, { stage: stageLabel(option.target.id) });
    const check = { ability: option.ability ? labels.ability(option.ability) : '', bonus: labels.modifier(option.bonus ?? 0), dc: option.dc ?? 0 };
    if (option.material) return formatMessage(t.repairMaterialHint, { ...check, material: materialLabel(option.material) });
    return formatMessage(option.touchUp ? t.repairNicksToolHint : t.repairToolHint, { ...check, cost: option.cost > 0 ? formatPurse(copperToCoins(option.cost, book), book, dictionary.currencies, locale) : '0' });
  };

  // Repair spells missing from the options get a reason (none known, off, or the item is broken)
  const blocked = care.spellBlocked(line.condition);
  const spellNames = new Intl.ListFormat(locale, { type: 'disjunction' }).format(care.spells.map((spell) => labels.entry('spell', spell.ref)));
  const mendingNote = blocked
    ? blocked.reason === 'off'
      ? t.repairSpellOff
      : blocked.reason === 'unknown'
        ? t.repairSpellUnknown
        : formatMessage(t.repairSpellBroken, { spell: spellNames })
    : null;

  return (
    <DetailDrawer
      open
      title={formatMessage(t.repairTitle, { item: labels.entry('item', line.ref) })}
      picture={picture}
      note={<Tag variant="gold">{dictionary.ui.houseRule}</Tag>}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        chosen ? (
          <Button variant="primary" fullWidth busy={busy} onClick={() => void run(chosen)}>
            {chosen.method === 'tool' ? t.repairRoll : t.repair}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-fg-secondary">{t.repairIntro}</p>
        {care.byRequest && <Alert tone="info">{t.repairByRequest}</Alert>}
        <StatFacts
          rows={[
            [t.repairNow, stageLabel(line.condition)],
            ...(chosen ? [[t.repairAfter, chosen.touchUp ? formatMessage(t.repairNicksTarget, { stage: stageLabel(chosen.target.id) }) : stageLabel(chosen.target.id)] as const] : []),
          ]}
        />
        {options.length === 0 ? (
          <p className="text-fg-secondary">{blocked ? t.repairNoTool : t.repairNone}</p>
        ) : (
          <section className="space-y-2">
            <h3 id={heading} className="realm-sheet-title">
              {t.repairWays}
            </h3>
            <WayList
              labelledBy={heading}
              value={chosen ? optionKey(chosen) : ''}
              onChange={setPicked}
              ways={options.map((option) => ({
                value: optionKey(option),
                label: option.method === 'tool' ? formatMessage(t.repairTool, { tool: option.tool ? labels.entry('item', option.tool) : '' }) : formatMessage(t.repairSpell, { spell: option.spell ? labels.entry('spell', option.spell) : '' }),
                disabled: !usable(option),
                detail: (
                  <>
                    {detailOf(option)}
                    {!usable(option) && <span className="block font-semibold text-warning">{option.tried ? t.repairTried : t.repairMaterialMissing}</span>}
                  </>
                ),
              }))}
            />
          </section>
        )}
        {mendingNote && (
          <p className="flex items-start gap-2 text-xs text-fg-secondary">
            <Icon name="info" className="mt-0.5 shrink-0" />
            {mendingNote}
          </p>
        )}
      </div>
    </DetailDrawer>
  );
}
