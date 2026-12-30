/**
 * What a value in the head of the sheet means and how it is made up
 * (redesign, stage 6), opened by `CoreStats` and `ArmorValue` and loaded
 * after the page.
 */
import DetailDrawer from '../../base/DetailDrawer';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/sheetInfo';
import '../../../i18n/parts/valueInfo';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure } from '../../../lib/ui/units';
import type { RulesLabels } from '../labels';
import StatFacts, { type StatFact } from './StatFacts';
import '../../../styles/sheet.css';

export type CoreValue = 'armor' | 'initiative' | 'speed' | 'proficiency' | 'passive';

interface CoreWindowProps {
  detail: CoreValue;
  sheet: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Speed with conditions, when it differs */
  speed?: number;
  onClose: () => void;
}

export default function CoreWindow({ detail, sheet, labels, dictionary, speed = sheet.speed, onClose }: CoreWindowProps) {
  const t = dictionary.characters.sheet;
  const info = dictionary.valueInfo.stats;
  const ac = sheet.armorClass;
  const armorParts = () => [
    sheet.creature ? t.fromStatBlock : ac.armor ? formatMessage(t.armorClassArmor, { name: labels.entry('item', ac.armor) }) : ac.unarmoredDefense ? t.armorClassUnarmored : t.armorClassBase,
    ...(ac.shield ? [formatMessage(t.armorClassShield, { name: labels.entry('item', ac.shield) })] : []),
    // Worn armor and shields lose part of their protection (phase L house rule)
    ...(ac.conditionLoss ? [formatMessage(dictionary.itemConditions.armorLoss, { loss: ac.conditionLoss })] : []),
    ...(ac.conditionBonus ? [formatMessage(dictionary.itemConditions.armorGain, { bonus: ac.conditionBonus })] : []),
  ];
  const values: Record<Exclude<CoreValue, 'armor'>, { title: string; rows: StatFact[]; text: string }> = {
    initiative: {
      title: t.initiative,
      rows: [
        [t.initiative, labels.modifier(sheet.initiative)],
        [info.initiativeBased, labels.modifier(sheet.abilities.dex.modifier)],
      ],
      text: info.initiative,
    },
    speed: { title: t.speed, rows: [[t.speed, sheet.creature ? labels.text(sheet.creature.speedText) : formatMeasure(speed, 'foot')]], text: info.speed },
    proficiency: {
      title: t.proficiency,
      rows: [[t.proficiency, labels.modifier(sheet.proficiencyBonus)], ...(sheet.creature ? [] : [[info.level, String(sheet.level)] as const])],
      text: info.proficiency,
    },
    passive: {
      title: t.passivePerception,
      rows: [
        [t.passivePerception, String(sheet.passivePerception)],
        [labels.skill('perception'), labels.modifier(sheet.skills.perception.bonus)],
      ],
      text: info.passive,
    },
  };
  const value = detail === 'armor' ? null : values[detail];

  return (
    <DetailDrawer open title={value ? value.title : formatMessage(t.armorClassDetails, { value: ac.value })} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-3">
        {value ? (
          <StatFacts rows={value.rows} />
        ) : (
          <>
            <h3 className="realm-sheet-title">{dictionary.sheetInfo.madeUp}</h3>
            <ul className="realm-surface realm-list-rule px-4">
              {armorParts().map((part) => (
                <li key={part} className="py-2.5 text-sm font-semibold">
                  {part}
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="text-sm text-fg-secondary">{value ? value.text : info.ac}</p>
        {detail === 'speed' && speed !== sheet.speed && <p className="text-xs text-warning">{formatMessage(info.speedReduced, { speed: formatMeasure(sheet.speed, 'foot') })}</p>}
        {detail === 'armor' && !sheet.creature && <p className="text-xs text-fg-muted">{t.armorClassHint}</p>}
      </div>
    </DetailDrawer>
  );
}
