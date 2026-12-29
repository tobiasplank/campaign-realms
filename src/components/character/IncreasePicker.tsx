/**
 * Picks the ability increases of a background: +2 and +1, or +1 three times,
 * only among the abilities it allows and never above 20. Used by the wizard,
 * by the fix on the sheet and by the DM's takeover.
 */
import SegmentedControl from '../base/SegmentedControl';
import type { TranslationDictionary } from '../../i18n/en';
import { canIncrease, type Increases } from '../../lib/rules/srd521/increases';
import type { AbilityScores } from '../../lib/rules/srd521/types';
import type { Ability } from '../../lib/srd/vocabulary';
import type { RulesLabels } from './labels';

interface IncreasePickerProps {
  allowed: readonly Ability[];
  value: Increases;
  /** Scores before the increase */
  base: AbilityScores | null;
  labels: RulesLabels;
  t: TranslationDictionary['characterWizard']['abilitiesStep'];
  /** The choice so far; may still miss a part */
  onChange: (value: Increases) => void;
}

export default function IncreasePicker({ allowed, value, base, labels, t, onChange }: IncreasePickerProps) {
  const chosen = allowed.some((ability) => value[ability]);
  const ones = allowed.filter((ability) => value[ability] === 1);
  const even = allowed.length >= 3 && ones.length === 3;
  const plusTwo = allowed.find((ability) => value[ability] === 2) ?? null;
  const plusOne = even ? null : (ones[0] ?? null);
  const split = (two: Ability | null, one: Ability | null) => onChange({ ...(two ? { [two]: 2 } : {}), ...(one && one !== two ? { [one]: 1 } : {}) });
  const options = (points: number) => allowed.map((ability) => ({ value: ability, label: labels.abilityShort(ability), disabled: !canIncrease(base, ability, points) }));
  const limited = allowed.some((ability) => !canIncrease(base, ability, 2));
  const first = allowed.find((ability) => canIncrease(base, ability, 2)) ?? null;

  return (
    <div className="space-y-3">
      <SegmentedControl<'split' | 'even' | null>
        label={t.bonusTitle}
        value={even ? 'even' : chosen ? 'split' : null}
        onChange={(mode) => (mode === 'even' ? onChange(Object.fromEntries(allowed.map((ability) => [ability, 1]))) : split(first, allowed.find((ability) => ability !== first && canIncrease(base, ability, 1)) ?? null))}
        options={[
          { value: 'split', label: t.bonusModes.split },
          ...(allowed.length >= 3 ? [{ value: 'even' as const, label: t.bonusModes.even, disabled: !allowed.every((ability) => canIncrease(base, ability, 1)) }] : []),
        ]}
      />
      {!even && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-fg-secondary">{t.plusTwo}</span>
            <SegmentedControl label={t.plusTwo} value={plusTwo} onChange={(next) => split(next, next === plusOne ? plusTwo : plusOne)} options={options(2)} />
          </div>
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-fg-secondary">{t.plusOne}</span>
            <SegmentedControl label={t.plusOne} value={plusOne} onChange={(next) => split(next === plusTwo ? plusOne : plusTwo, next)} options={options(1)} />
          </div>
        </div>
      )}
      {limited && <p className="text-xs text-fg-muted">{t.bonusLimit}</p>}
    </div>
  );
}
