/**
 * The pursuit part of the encounter wizard (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): who flees, where it runs and how far apart both sides
 * begin. In the lobby the set-up opens with these values.
 */
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import type { Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/chase';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightStart';
import { SURROUNDINGS } from '../../lib/encounters/events';
import { PURSUIT_QUARRIES, type PursuitSettings } from '../../lib/encounters/pursuit';
import type { PursuitRules } from '../../lib/encounters/pursuitRules';
import { formatMessage } from '../../lib/ui/format';
import { formatMeasure } from '../../lib/ui/units';

const PRESETS = ['near', 'medium', 'far'] as const;

interface PursuitWizardFieldsProps {
  dictionary: TranslationDictionary;
  lang: Locale;
  rules: PursuitRules;
  value: PursuitSettings;
  onChange: (value: PursuitSettings) => void;
}

export default function PursuitWizardFields({ dictionary, lang, rules, value, onChange }: PursuitWizardFieldsProps) {
  const t = dictionary.encounters.pursuit;
  const w = dictionary.chase.wizard;
  const setup = dictionary.fightStart.setup;
  const { surroundings, ...rest } = value;
  const distance = value.distance ?? rules.medium;
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-fg">{t.quarry}</p>
        <SegmentedControl label={t.quarry} value={value.quarry} options={PURSUIT_QUARRIES.map((quarry) => ({ value: quarry, label: t.quarries[quarry] }))} onChange={(quarry) => onChange({ ...value, quarry })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={w.surroundings}
          value={surroundings ?? 'none'}
          options={[...SURROUNDINGS.map((place) => ({ value: place, label: setup.places[place] })), { value: 'none' as const, label: setup.noTable }]}
          onChange={(place) => onChange(place === 'none' ? rest : { ...rest, surroundings: place })}
        />
        <div className="space-y-1.5">
          <span className="block text-sm font-medium text-fg">{w.distance}</span>
          <SegmentedControl
            label={w.distance}
            value={PRESETS.find((name) => rules[name] === distance) ?? null}
            options={PRESETS.map((name) => ({ value: name, label: formatMessage(setup.distances[name], { distance: formatMeasure(rules[name], 'foot', lang) }) }))}
            onChange={(name) => name && onChange({ ...value, distance: rules[name] })}
          />
        </div>
      </div>
      <p className="text-xs text-fg-muted">{w.hint}</p>
    </div>
  );
}
