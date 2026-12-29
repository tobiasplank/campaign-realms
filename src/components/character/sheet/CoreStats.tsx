/**
 * Core values in the head of the character sheet (phase F2): Armor Class as
 * a coat of arms, the hit point potion next to it (`potion`), and
 * Proficiency Bonus, Initiative (rolls with a roller), Speed and Passive
 * Perception as capsules. A small "i" on each value (shown on hover) opens
 * its rules and how the value is made up.
 */
import { useCallback, useState, type ReactNode } from 'react';
import InfoDot from './InfoDot';
import DetailDrawer from '../../base/DetailDrawer';
import { ArmorShield, StatCapsule } from '../../play/Vitals';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';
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
  /** The hit point potion with its controls, between the shield and the capsules (playable sheet) */
  potion?: ReactNode;
  /** Below the capsules (rest buttons) */
  after?: ReactNode;
}

type Detail = 'ac' | 'initiative' | 'speed' | 'proficiency' | 'passive';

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

export default function CoreStats({ sheet, labels, dictionary, roller, speed, potion, after }: CoreStatsProps) {
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const [detail, setDetail] = useState<Detail | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const ac = sheet.armorClass;
  const parts = [
    sheet.creature ? t.fromStatBlock : ac.armor ? formatMessage(t.armorClassArmor, { name: labels.entry('item', ac.armor) }) : ac.unarmoredDefense ? t.armorClassUnarmored : t.armorClassBase,
    ...(ac.shield ? [formatMessage(t.armorClassShield, { name: labels.entry('item', ac.shield) })] : []),
    // Worn armor and shields lose part of their protection (phase L house rule)
    ...(ac.conditionLoss ? [formatMessage(dictionary.itemConditions.armorLoss, { loss: ac.conditionLoss })] : []),
    ...(ac.conditionBonus ? [formatMessage(dictionary.itemConditions.armorGain, { bonus: ac.conditionBonus })] : []),
  ];

  const titles: Record<Detail, string> = {
    ac: formatMessage(t.armorClassDetails, { value: ac.value }),
    initiative: t.initiative,
    speed: t.speed,
    proficiency: t.proficiency,
    passive: t.passivePerception,
  };
  const info = dictionary.characters.info;
  const reduced = speed !== undefined && speed !== sheet.speed;
  // Every value has a small "i" (shown on hover) for its rules; Initiative still rolls on click.
  // It sits on the shape's own corner: inside the shield's crest, at the right end inside a capsule.
  const host = (key: Detail, name: string, tile: ReactNode, shape: 'shield' | 'capsule' = 'capsule') => (
    <div className={`realm-info-host realm-info-host--${shape} flex`}>
      <InfoDot label={formatMessage(info.details, { name })} onClick={() => setDetail(key)} />
      {tile}
    </div>
  );

  return (
    <div className="realm-vitals">
      <div className="realm-vitals__col">
        {host('ac', t.armorClass, <ArmorShield value={ac.value} short={t.armorClassShort} label={t.armorClass} />, 'shield')}
        <span className="realm-vitals__caption">{t.armorClass}</span>
      </div>
      {potion}
      <div className="realm-vitals__col realm-vitals__col--capsules">
        <div className="realm-vitals__capsules">
          {host(
            'proficiency',
            t.proficiency,
            <StatCapsule icon="star" value={labels.modifier(sheet.proficiencyBonus)} label={t.proficiency} />,
          )}
          {host(
            'initiative',
            t.initiative,
            <StatCapsule
              icon="hourglass"
              value={labels.modifier(sheet.initiative)}
              label={t.initiative}
              ariaLabel={roller ? formatMessage(play.roll, { label: play.initiative }) : undefined}
              onClick={roller ? () => roller.d20('initiative', play.initiative, sheet.initiative, 'dex') : undefined}
            />,
          )}
          {host(
            'speed',
            t.speed,
            <StatCapsule icon="footprints" value={formatMeasure(speed ?? sheet.speed, 'foot')} label={t.speed} tone={reduced ? 'warning' : undefined} />,
          )}
          {host('passive', t.passivePerception, <StatCapsule icon="eye" value={String(sheet.passivePerception)} label={t.passivePerception} />)}
        </div>
        {after}
      </div>
      <DetailDrawer open={detail !== null} title={detail ? titles[detail] : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail === 'ac' && (
          <div className="space-y-3">
            <ul className="space-y-1 text-sm text-fg-secondary">
              {parts.map((part) => (
                <li key={part}>{part}</li>
              ))}
            </ul>
            <p className="text-sm text-fg-secondary">{info.stats.ac}</p>
            {!sheet.creature && <p className="text-xs text-fg-muted">{t.armorClassHint}</p>}
          </div>
        )}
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
