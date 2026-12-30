/**
 * Window of a weapon in the "Actions" tab (redesign, stage 6): its values,
 * the hands that hold it, its condition with the repair, its ammunition,
 * then mastery, properties and text. The next roll stands at the bottom.
 */
import { useId, useState, type ReactNode } from 'react';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import type { TranslationDictionary } from '../../../i18n/en';
import { pageLocale } from '../../../i18n/load';
import '../../../i18n/parts/aiMark';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/content';
import '../../../i18n/parts/items';
import '../../../i18n/parts/sheetInfo';
import '../../../i18n/parts/vocabulary';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import { UNARMED_STRIKE, type WeaponAttack } from '../../../lib/play/attacks';
import { localDice } from '../../../lib/play/dice';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { weaponFacts } from '../../content/valueFacts';
import WeaponTerms from '../../terms/WeaponTerms';
import type { RulesLabels } from '../labels';
import type { ItemCare } from '../useItemCare';
import RepairDrawer from './RepairDrawer';
import StatFacts, { type StatFact } from './StatFacts';
import '../../../styles/sheet.css';

export { styles } from '../../terms/WeaponTerms';

interface WeaponWindowProps {
  attack: WeaponAttack;
  title: string;
  picture: ReactNode;
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Which hands hold it and which could; null where nothing is worn */
  hands: { value: string; options: { value: string; label: string }[]; onChange: (value: string) => void } | null;
  /** Name of its condition; null without item conditions */
  stage: string | null;
  care: ItemCare | null;
  book: CurrencyBook;
  /** What is left to shoot with */
  ammo: { name: string; left: number } | null;
  /** The next roll with this weapon; null where nobody rolls */
  roll: { label: string; run: () => void } | null;
  /** Takes it in hand, where it lies ready but isn't held */
  onTake: (() => void) | null;
  /** Why it can't attack right now */
  blocked: string | null;
  onClose: () => void;
}

export default function WeaponWindow({ attack, title, picture, sheet, content, labels, dictionary, hands, stage, care, book, ammo, roll, onTake, blocked, onClose }: WeaponWindowProps) {
  const handsId = useId();
  const [repairing, setRepairing] = useState(false);
  const w = dictionary.sheetInfo.weapon;
  const { values, damageTypes } = dictionary.vocabulary;
  const play = dictionary.characters.play;
  const conditions = dictionary.itemConditions;
  const item = attack.ref === UNARMED_STRIKE ? null : content.get('item', attack.ref);
  const weapon = item?.data.weapon;
  const { condition } = attack;

  if (repairing && care && condition) {
    return <RepairDrawer line={{ ref: attack.ref, condition }} picture={picture} care={care} book={book} onClose={onClose} labels={labels} dictionary={dictionary} locale={pageLocale()} />;
  }

  const durability = care?.durability(attack.ref, condition) ?? null;
  const change = attack.unusable
    ? conditions.unusable
    : attack.damagePercent < 100
      ? formatMessage(conditions.damageAfter, { percent: attack.damagePercent })
      : attack.conditionBonus
        ? formatMessage(conditions.damageRaised, { bonus: attack.conditionBonus, stage: stage ?? '' })
        : null;
  const rows: StatFact[] = [
    [play.attack, labels.modifier(attack.attackBonus), attack.proficient ? null : play.notProficient],
    ...(weapon ? weaponFacts(weapon, dictionary, undefined, attack) : [[values.damage, `${localDice(attack.damage, dictionary.characters.rolls)} ${damageTypes[attack.damageType]}`] as const]),
    ...(weapon ? [[w.category, dictionary.contentWizard.item.weaponCategories[weapon.category]] as const] : []),
    ...(ammo ? [[ammo.name, String(ammo.left)] as const] : []),
  ];
  const text = item ? labels.text(item.description) : '';

  return (
    <DetailDrawer
      open
      title={title}
      picture={picture}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        onTake ? (
          <Button variant="primary" fullWidth onClick={onTake}>
            {play.takeInHand}
          </Button>
        ) : roll && !blocked ? (
          <Button
            variant="primary"
            fullWidth
            onClick={() => {
              onClose();
              roll.run();
            }}
          >
            {roll.label}
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <AiStageTag labels={dictionary.aiMark} marked={item?.ai} />
        {hands && (
          <section className="space-y-2">
            <h3 id={handsId} className="realm-sheet-title">
              {w.hands}
            </h3>
            <SegmentedControl options={hands.options} value={hands.value} onChange={hands.onChange} label={w.hands} />
          </section>
        )}
        {blocked && !onTake && <p className="text-sm text-fg-secondary">{blocked}</p>}
        <StatFacts rows={rows} />
        {stage && (
          <section className="space-y-2">
            <h3 className="realm-sheet-title">{conditions.conditionHouseRule}</h3>
            <div className="realm-surface flex min-h-14 items-center justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{stage}</p>
                {durability && <p className="text-2xs text-fg-secondary">{formatMessage(dictionary.characters.equipment.durabilityLeft, { left: Math.round(durability.left), total: durability.total })}</p>}
                {change && <p className="text-2xs text-fg-secondary">{change}</p>}
              </div>
              {condition && care?.needsRepair(attack.ref, condition) && (
                <Button size="sm" onClick={() => setRepairing(true)}>
                  {conditions.repair}
                </Button>
              )}
            </div>
          </section>
        )}
        {!weapon && <p className="text-sm text-fg-secondary">{w.unarmed}</p>}
        {weapon && <WeaponTerms weapon={attack.ref} sheet={sheet} content={content} dictionary={dictionary} locale={pageLocale()} />}
        {text && <RulesText text={text} />}
      </div>
    </DetailDrawer>
  );
}
