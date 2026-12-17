/**
 * Core values in the header of the character page: Armor Class, Initiative
 * (rolls with a roller), Speed and Proficiency Bonus. A small "i" on each
 * tile (shown on hover) opens its rules and how the value is made up.
 * Tiles match the height of the hit point pills.
 */
import { useCallback, useState, type ReactNode } from 'react';
import InfoDot from './InfoDot';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';
import { formatMeasure } from '../../../lib/ui/units';

interface CoreStatsProps {
  sheet: CharacterSheet;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  roller?: Roller;
  /** Speed with conditions (Exhaustion, Grappled, ...), when it differs */
  speed?: number;
}

function Tile({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <>
      <span className="block text-2xs text-fg-muted whitespace-nowrap">{label}</span>
      <span className={`block font-mono text-2xl font-bold leading-tight ${accent ? 'text-heading' : 'text-fg'}`}>{value}</span>
    </>
  );
}

type Detail = 'ac' | 'initiative' | 'speed' | 'proficiency';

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

export default function CoreStats({ sheet, labels, dictionary, roller, speed }: CoreStatsProps) {
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const [detail, setDetail] = useState<Detail | null>(null);
  const close = useCallback(() => setDetail(null), []);
  const ac = sheet.armorClass;
  const parts = [
    ac.armor ? formatMessage(t.armorClassArmor, { name: labels.entry('item', ac.armor) }) : ac.unarmoredDefense ? t.armorClassUnarmored : t.armorClassBase,
    ...(ac.shield ? [formatMessage(t.armorClassShield, { name: labels.entry('item', ac.shield) })] : []),
    // Worn armor and shields lose part of their protection (phase L house rule)
    ...(ac.conditionLoss ? [formatMessage(dictionary.itemConditions.armorLoss, { loss: ac.conditionLoss })] : []),
    ...(ac.conditionBonus ? [formatMessage(dictionary.itemConditions.armorGain, { bonus: ac.conditionBonus })] : []),
  ];

  const titles: Record<Detail, string> = { ac: formatMessage(t.armorClassDetails, { value: ac.value }), initiative: t.initiative, speed: t.speed, proficiency: t.proficiency };
  const info = dictionary.characters.info;
  const reduced = speed !== undefined && speed !== sheet.speed;
  // Every tile has a small "i" (shown on hover) for its rules; Initiative still rolls on click
  const host = (key: Detail, name: string, tile: ReactNode) => (
    <div className="realm-info-host realm-info-host--corner flex">
      <InfoDot label={formatMessage(info.details, { name })} onClick={() => setDetail(key)} />
      {tile}
    </div>
  );

  return (
    <>
      {host(
        'ac',
        t.armorClass,
        <div className="realm-stat-tile">
          <span className="flex items-center gap-1 text-2xs text-fg-muted whitespace-nowrap">
            <Icon name="shield" className="text-accent" />
            {t.armorClass}
          </span>
          <span className="block font-mono text-2xl font-bold leading-tight text-heading">{ac.value}</span>
        </div>,
      )}
      {host(
        'initiative',
        t.initiative,
        roller ? (
          <button
            type="button"
            className="realm-stat-tile realm-stat-tile--action"
            aria-label={formatMessage(play.roll, { label: play.initiative })}
            onClick={() => roller.d20('initiative', play.initiative, sheet.initiative, 'dex')}
          >
            <Tile label={t.initiative} value={labels.modifier(sheet.initiative)} accent />
          </button>
        ) : (
          <div className="realm-stat-tile">
            <Tile label={t.initiative} value={labels.modifier(sheet.initiative)} />
          </div>
        ),
      )}
      {host(
        'speed',
        t.speed,
        <div className="realm-stat-tile">
          <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.speed}</span>
          <span className={`block font-mono text-2xl font-bold leading-tight ${reduced ? 'text-warning' : 'text-fg'}`}>{formatMeasure(speed ?? sheet.speed, 'foot')}</span>
        </div>,
      )}
      {host(
        'proficiency',
        t.proficiency,
        <div className="realm-stat-tile">
          <Tile label={t.proficiency} value={labels.modifier(sheet.proficiencyBonus)} />
        </div>,
      )}
      <DetailDrawer open={detail !== null} title={detail ? titles[detail] : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail === 'ac' && (
          <div className="space-y-3">
            <ul className="space-y-1 text-sm text-fg-secondary">
              {parts.map((part) => (
                <li key={part}>{part}</li>
              ))}
            </ul>
            <p className="text-sm text-fg-secondary">{info.stats.ac}</p>
            <p className="text-xs text-fg-muted">{t.armorClassHint}</p>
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
            <StatFacts rows={[[t.speed, formatMeasure(speed ?? sheet.speed, 'foot')]]} />
            <p className="text-sm text-fg-secondary">{info.stats.speed}</p>
            {reduced && <p className="text-xs text-warning">{formatMessage(info.stats.speedReduced, { speed: formatMeasure(sheet.speed, 'foot') })}</p>}
          </div>
        )}
        {detail === 'proficiency' && (
          <div className="space-y-3">
            <StatFacts rows={[[t.proficiency, labels.modifier(sheet.proficiencyBonus)], [info.stats.level, String(sheet.level)]]} />
            <p className="text-sm text-fg-secondary">{info.stats.proficiency}</p>
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
