/**
 * Core values in the head of the character sheet (redesign, stage 6):
 * the Armor Class beside the hit points (`ArmorValue`), and Proficiency
 * Bonus, Initiative (rolls with a roller), Speed and Passive Perception in a
 * row (`CoreStats`). Every value opens its rules and how it is made up;
 * Initiative rolls instead and has a small "i" for them.
 */
import { useCallback, useState } from 'react';
import Icon, { type IconName } from '../../base/Icon';
import InfoDot from './InfoDot';
import DetailDrawer from '../../base/DetailDrawer';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import '../../../i18n/parts/sheetInfo';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';
import type { HeadParts } from '../CharacterHeader';
import HitPointBar from '../../play/HitPointBar';
import { formatMeasure } from '../../../lib/ui/units';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

interface CoreStatsProps {
  sheet: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  /** Speed with conditions (Exhaustion, Grappled, ...), when it differs */
  speed?: number;
}

type Detail = 'initiative' | 'speed' | 'proficiency' | 'passive';

/** Values at the top of a stat's details */
export function StatFacts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-fg-muted">{term}</dt>
          <dd className="font-mono font-semibold text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The Armor Class as a number; it opens what it is made of */
export function ArmorValue({ sheet, labels, dictionary }: Pick<CoreStatsProps, 'sheet' | 'labels' | 'dictionary'>) {
  const t = dictionary.characters.sheet;
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ac = sheet.armorClass;
  const parts = [
    sheet.creature ? t.fromStatBlock : ac.armor ? formatMessage(t.armorClassArmor, { name: labels.entry('item', ac.armor) }) : ac.unarmoredDefense ? t.armorClassUnarmored : t.armorClassBase,
    ...(ac.shield ? [formatMessage(t.armorClassShield, { name: labels.entry('item', ac.shield) })] : []),
    // Worn armor and shields lose part of their protection (phase L house rule)
    ...(ac.conditionLoss ? [formatMessage(dictionary.itemConditions.armorLoss, { loss: ac.conditionLoss })] : []),
    ...(ac.conditionBonus ? [formatMessage(dictionary.itemConditions.armorGain, { bonus: ac.conditionBonus })] : []),
  ];
  return (
    <>
      <button type="button" className="realm-sheet-stat realm-sheet-stat--armor" aria-label={formatMessage(t.armorClassDetails, { value: ac.value })} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="realm-sheet-stat__value realm-num">{ac.value}</span>
        <span className="realm-sheet-stat__label">{t.armorShort}</span>
      </button>
      <DetailDrawer open={open} title={formatMessage(t.armorClassDetails, { value: ac.value })} onClose={close} closeLabel={dictionary.ui.close}>
        {open && (
          <div className="space-y-3">
            <ul className="space-y-1 text-sm text-fg-secondary">
              {parts.map((part) => (
                <li key={part}>{part}</li>
              ))}
            </ul>
            <p className="text-sm text-fg-secondary">{dictionary.sheetInfo.stats.ac}</p>
            {!sheet.creature && <p className="text-xs text-fg-muted">{t.armorClassHint}</p>}
          </div>
        )}
      </DetailDrawer>
    </>
  );
}

/** The head of a sheet nobody plays here: its values without buttons (drafts, other members' characters, checkpoints) */
export const stillHead = (sheet: CharacterSheet, labels: RulesLabels, dictionary: TranslationDictionary): HeadParts => ({
  vitals: (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <HitPointBar hp={sheet.hitPoints.max} max={sheet.hitPoints.max}>
          {formatMessage(dictionary.characters.play.hpMax, { max: sheet.hitPoints.max })}
        </HitPointBar>
      </div>
      <ArmorValue sheet={sheet} labels={labels} dictionary={dictionary} />
    </div>
  ),
  values: <CoreStats sheet={sheet} labels={labels} dictionary={dictionary} />,
});

export default function CoreStats({ sheet, labels, dictionary, roller, speed }: CoreStatsProps) {
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const [detail, setDetail] = useState<Detail | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const titles: Record<Detail, string> = {
    initiative: t.initiative,
    speed: t.speed,
    proficiency: t.proficiency,
    passive: t.passivePerception,
  };
  const info = dictionary.sheetInfo;
  const reduced = speed !== undefined && speed !== sheet.speed;
  const stat = (key: Detail, icon: IconName, value: string, short: string, roll?: () => void) => {
    const shown = (
      <>
        <Icon name={icon} className="realm-sheet-stat__icon" />
        <span className={`realm-sheet-stat__value realm-num${key === 'speed' && reduced ? ' text-warning' : ''}`}>{value}</span>
        <span className="realm-sheet-stat__label">{short}</span>
      </>
    );
    if (roll) {
      return (
        <div className="realm-info-host realm-info-host--corner">
          <InfoDot label={formatMessage(info.details, { name: titles[key] })} onClick={() => setDetail(key)} />
          <button type="button" className="realm-sheet-stat realm-sheet-stat--roll" aria-label={formatMessage(play.roll, { label: titles[key] })} onClick={roll}>
            {shown}
          </button>
        </div>
      );
    }
    return (
      <button type="button" className="realm-sheet-stat" aria-label={`${titles[key]}: ${value}`} title={titles[key]} aria-haspopup="dialog" onClick={() => setDetail(key)}>
        {shown}
      </button>
    );
  };

  return (
    <div className="realm-sheet-stats">
      {stat('proficiency', 'star', labels.modifier(sheet.proficiencyBonus), t.proficiencyShort)}
      {stat('initiative', 'hourglass', labels.modifier(sheet.initiative), t.initiative, roller ? () => roller.d20('initiative', play.initiative, sheet.initiative, 'dex') : undefined)}
      {stat('speed', 'footprints', formatMeasure(speed ?? sheet.speed, 'foot'), t.speedShort)}
      {stat('passive', 'eye', String(sheet.passivePerception), t.passiveShort)}
      <DetailDrawer open={detail !== null} title={detail ? titles[detail] : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail === 'initiative' && (
          <div className="space-y-3">
            <StatFacts rows={[[t.initiative, labels.modifier(sheet.initiative)], [info.stats.initiativeBased, labels.modifier(sheet.abilities.dex.modifier)]]} />
            <p className="text-sm text-fg-secondary">{info.stats.initiative}</p>
          </div>
        )}
        {detail === 'speed' && (
          <div className="space-y-3">
            <StatFacts rows={[[t.speed, sheet.creature ? labels.text(sheet.creature.speedText) : formatMeasure(speed ?? sheet.speed, 'foot')]]} />
            <p className="text-sm text-fg-secondary">{info.stats.speed}</p>
            {reduced && <p className="text-xs text-warning">{formatMessage(info.stats.speedReduced, { speed: formatMeasure(sheet.speed, 'foot') })}</p>}
          </div>
        )}
        {detail === 'proficiency' && (
          <div className="space-y-3">
            <StatFacts rows={[[t.proficiency, labels.modifier(sheet.proficiencyBonus)], ...(sheet.creature ? [] : [[info.stats.level, String(sheet.level)] as [string, string]])]} />
            <p className="text-sm text-fg-secondary">{info.stats.proficiency}</p>
          </div>
        )}
        {detail === 'passive' && (
          <div className="space-y-3">
            <StatFacts rows={[[t.passivePerception, String(sheet.passivePerception)], [labels.skill('perception'), labels.modifier(sheet.skills.perception.bonus)]]} />
            <p className="text-sm text-fg-secondary">{info.stats.passive}</p>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
