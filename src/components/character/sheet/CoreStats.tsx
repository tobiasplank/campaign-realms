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
import type { CoreValue } from './CoreWindow';
import { later } from '../../base/Later';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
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

const CoreWindow = later(() => import('./CoreWindow'), { ahead: true });

/** The Armor Class as a number; it opens what it is made of */
export function ArmorValue({ sheet, labels, dictionary }: Pick<CoreStatsProps, 'sheet' | 'labels' | 'dictionary'>) {
  const t = dictionary.characters.sheet;
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button type="button" className="realm-sheet-stat realm-sheet-stat--armor" aria-label={formatMessage(t.armorClassDetails, { value: sheet.armorClass.value })} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="realm-sheet-stat__value realm-num">{sheet.armorClass.value}</span>
        <span className="realm-sheet-stat__label">{t.armorShort}</span>
      </button>
      {open && <CoreWindow detail="armor" sheet={sheet} labels={labels} dictionary={dictionary} onClose={close} />}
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
  const [detail, setDetail] = useState<CoreValue | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const titles: Record<CoreValue, string> = {
    armor: t.armorShort,
    initiative: t.initiative,
    speed: t.speed,
    proficiency: t.proficiency,
    passive: t.passivePerception,
  };
  const info = dictionary.sheetInfo;
  const reduced = speed !== undefined && speed !== sheet.speed;
  const stat = (key: CoreValue, icon: IconName, value: string, short: string, roll?: () => void) => {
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
      {detail && <CoreWindow detail={detail} sheet={sheet} labels={labels} dictionary={dictionary} {...(speed === undefined ? {} : { speed })} onClose={close} />}
    </div>
  );
}
