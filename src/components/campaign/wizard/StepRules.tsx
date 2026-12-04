import Alert from '../../base/Alert';
import Checkbox from '../../base/Checkbox';
import SegmentedControl from '../../base/SegmentedControl';
import Toggle from '../../base/Toggle';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { ABILITY_METHODS, type AbilityMethod } from '../../../lib/rules/srd521/types';
import type { CampaignStepProps } from './types';

/** Offered starting levels; the database accepts 1 to 20 */
const LEVEL_OPTIONS = [1, 3, 5, 10, 20] as const;

/** Rules for characters in this campaign (plan section 6.5) */
export default function StepRules({ data, update, t }: CampaignStepProps) {
  const r = t.rules;
  const rules = data.rules;
  const set = (patch: Partial<typeof rules>) => update({ rules: { ...rules, ...patch } });

  const toggleMethod = (method: AbilityMethod, checked: boolean) => {
    const next = new Set(rules.abilityMethods);
    if (checked) next.add(method);
    else next.delete(method);
    set({ abilityMethods: ABILITY_METHODS.filter((candidate) => next.has(candidate)) });
  };

  const levels = [...new Set([...LEVEL_OPTIONS, rules.maxStartingLevel])].sort((a, b) => a - b);

  return (
    <div className="space-y-6">
      <WizardStepHeader title={r.title} description={r.description} />

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-fg">{r.methodsLabel}</legend>
        {ABILITY_METHODS.map((method) => (
          <Checkbox
            key={method}
            checked={rules.abilityMethods.includes(method)}
            onChange={(checked) => toggleMethod(method, checked)}
            label={r.methods[method]}
            description={r.methodsHint[method]}
          />
        ))}
        {rules.abilityMethods.includes('rolled') && <Alert tone="info">{r.rolledNote}</Alert>}
      </fieldset>

      <fieldset className="space-y-2.5">
        <legend className="text-sm font-medium text-fg">{r.levelLabel}</legend>
        <SegmentedControl<number>
          label={r.levelLabel}
          value={rules.maxStartingLevel}
          onChange={(maxStartingLevel) => set({ maxStartingLevel })}
          options={levels.map((value) => ({ value, label: String(value) }))}
        />
        <p className="text-xs text-fg-muted">{r.levelHint}</p>
      </fieldset>

      <Toggle checked={rules.homebrew} onChange={(homebrew) => set({ homebrew })} label={r.homebrewLabel} description={r.homebrewHint} />
    </div>
  );
}
