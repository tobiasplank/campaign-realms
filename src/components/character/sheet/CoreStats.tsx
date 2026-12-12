/**
 * Core values in the header of the character page: Armor Class (opens how
 * it is made up), Initiative (rolls with a roller), Speed and Proficiency
 * Bonus. Tiles match the height of the hit point pills.
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import type { TranslationDictionary } from '../../../i18n/en';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import type { RulesLabels } from '../labels';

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

export default function CoreStats({ sheet, labels, dictionary, roller, speed }: CoreStatsProps) {
  const t = dictionary.characters.sheet;
  const play = dictionary.characters.play;
  const [armorOpen, setArmorOpen] = useState(false);
  const closeArmor = useCallback(() => setArmorOpen(false), []);
  const ac = sheet.armorClass;
  const parts = [
    ac.armor ? formatMessage(t.armorClassArmor, { name: labels.entry('item', ac.armor) }) : ac.unarmoredDefense ? t.armorClassUnarmored : t.armorClassBase,
    ...(ac.shield ? [formatMessage(t.armorClassShield, { name: labels.entry('item', ac.shield) })] : []),
    // Worn armor and shields lose part of their protection (phase L house rule)
    ...(ac.conditionLoss ? [formatMessage(dictionary.itemConditions.armorLoss, { loss: ac.conditionLoss })] : []),
  ];

  return (
    <>
      <button type="button" className="realm-stat-tile realm-stat-tile--action" aria-haspopup="dialog" onClick={() => setArmorOpen(true)}>
        <span className="flex items-center gap-1 text-2xs text-fg-muted whitespace-nowrap">
          <Icon name="shield" className="text-accent" />
          {t.armorClass}
        </span>
        <span className="block font-mono text-2xl font-bold leading-tight text-heading">{ac.value}</span>
      </button>
      {roller ? (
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
      )}
      <div className="realm-stat-tile" title={speed !== undefined && speed !== sheet.speed ? formatMessage(dictionary.characters.conditions.speedBase, { speed: formatMessage(t.feet, { value: sheet.speed }) }) : undefined}>
        <span className="block text-2xs text-fg-muted whitespace-nowrap">{t.speed}</span>
        <span className={`block font-mono text-2xl font-bold leading-tight ${speed !== undefined && speed !== sheet.speed ? 'text-warning' : 'text-fg'}`}>
          {formatMessage(t.feet, { value: speed ?? sheet.speed })}
        </span>
      </div>
      <div className="realm-stat-tile">
        <Tile label={t.proficiency} value={labels.modifier(sheet.proficiencyBonus)} />
      </div>
      <DetailDrawer open={armorOpen} title={formatMessage(t.armorClassDetails, { value: ac.value })} onClose={closeArmor} closeLabel={dictionary.ui.close}>
        <ul className="space-y-1 text-sm text-fg-secondary">
          {parts.map((part) => (
            <li key={part}>{part}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-fg-muted">{t.armorClassHint}</p>
      </DetailDrawer>
    </>
  );
}
