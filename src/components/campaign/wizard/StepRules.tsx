/**
 * Campaign wizard step: character rules (ability score methods, levels,
 * approval, advancement) and the campaign's units of measure.
 */
import Checkbox from '../../base/Checkbox';
import SegmentedControl from '../../base/SegmentedControl';
import Toggle from '../../base/Toggle';
import { countsAtOnce, fitPlayerAdvancement, playerAdvancementsFor } from '../../../lib/campaign/rules';
import { FREE_TEXT_ITEM_RULES } from '../../../lib/campaign/freeTextRule';
import { ABILITY_METHODS, ADVANCEMENTS, type AbilityMethod, type Advancement } from '../../../lib/rules/srd521/types';
import { APPROVAL_MODES, type ApprovalMode } from '../../../lib/campaign/approvalMode';
import { UNIT_CHOICES, type UnitChoice } from '../../../lib/campaign/units';
import type { RulesStepProps } from './types';

/** Offered higher starting levels; the database accepts 1 to 20 */
const LEVEL_OPTIONS = [3, 5, 10, 20] as const;
const HIGHER_LEVEL_DEFAULT = 3;

/** Rules for characters in this campaign (plan section 6.5), a section of the settings step */
export default function StepRules({ data, update, t, playerEntryNote }: RulesStepProps) {
  const r = t.rules;
  const rules = data.rules;
  const set = (patch: Partial<typeof rules>) => update({ rules: { ...rules, ...patch } });

  const toggleMethod = (method: AbilityMethod, checked: boolean) => {
    const next = new Set(rules.abilityMethods);
    if (checked) next.add(method);
    else next.delete(method);
    set({ abilityMethods: ABILITY_METHODS.filter((candidate) => next.has(candidate)) });
  };

  // Level 1 is the normal case; a higher starting level is an explicit option.
  const higherLevel = rules.maxStartingLevel > 1;
  const levels = [...new Set([...LEVEL_OPTIONS, ...(higherLevel ? [rules.maxStartingLevel] : [])])].sort((a, b) => a - b);
  const playerOptions = playerAdvancementsFor(rules.advancement);
  const setAdvancement = (advancement: Advancement) =>
    set({ advancement, playerAdvancement: fitPlayerAdvancement(advancement, rules.playerAdvancement) });

  return (
    <div className="space-y-6">
      <div>
        <h4 className="text-sm font-serif font-bold text-heading">{r.title}</h4>
        <p className="text-xs text-fg-muted mt-1 max-w-2xl leading-relaxed">{r.description}</p>
      </div>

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
      </fieldset>

      <div className="space-y-2.5">
        <Toggle
          checked={higherLevel}
          onChange={(on) => set({ maxStartingLevel: on ? HIGHER_LEVEL_DEFAULT : 1 })}
          label={r.levelLabel}
          description={r.levelHint}
        />
        {higherLevel && (
          <SegmentedControl<number>
            label={r.levelValueLabel}
            value={rules.maxStartingLevel}
            onChange={(maxStartingLevel) => set({ maxStartingLevel })}
            options={levels.map((value) => ({ value, label: String(value) }))}
          />
        )}
      </div>

      <Toggle checked={rules.homebrew} onChange={(homebrew) => set({ homebrew })} label={r.homebrewLabel} description={r.homebrewHint} />
      <Toggle checked={rules.multiclass} onChange={(multiclass) => set({ multiclass })} label={r.multiclassLabel} description={r.multiclassHint} />

      <div className="space-y-2.5">
        <p className="text-sm font-medium text-fg">{r.approvalLabel}</p>
        <SegmentedControl<ApprovalMode>
          label={r.approvalLabel}
          value={data.approval}
          onChange={(approval) => update({ approval })}
          options={APPROVAL_MODES.map((value) => ({ value, label: r.approval[value] }))}
        />
        <p className="text-xs text-fg-muted max-w-2xl leading-relaxed">{r.approvalHint[data.approval]}</p>
      </div>

      <div className="space-y-2.5">
        <p className="text-sm font-medium text-fg" id="rules-advancement">{r.advancementLabel}</p>
        <SegmentedControl<Advancement>
          label={r.advancementLabel}
          value={rules.advancement}
          onChange={setAdvancement}
          options={ADVANCEMENTS.map((value) => ({ value, label: r.advancement[value] }))}
        />
        <p className="text-xs text-fg-muted max-w-2xl leading-relaxed">{r.advancementHint[rules.advancement]}</p>
      </div>

      {playerOptions.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-sm font-medium text-fg">{r.playerAdvancementLabel}</p>
          <SegmentedControl
            label={r.playerAdvancementLabel}
            value={rules.playerAdvancement}
            onChange={(playerAdvancement) => set({ playerAdvancement })}
            options={playerOptions.map((value) => ({ value, label: r.playerAdvancement[value] }))}
          />
          <p className="text-xs text-fg-muted max-w-2xl leading-relaxed">
            {rules.advancement === 'xp' ? r.playerAdvancementHintXp[rules.playerAdvancement] : r.playerAdvancementHintMilestone[rules.playerAdvancement]}
          </p>
          {countsAtOnce(rules, { kind: 'xp' }) && playerEntryNote}
        </div>
      )}

      <div className="space-y-2.5">
        <p className="text-sm font-medium text-fg">{r.freeTextItemsLabel}</p>
        <SegmentedControl
          label={r.freeTextItemsLabel}
          value={rules.freeTextItems}
          onChange={(freeTextItems) => set({ freeTextItems })}
          options={FREE_TEXT_ITEM_RULES.map((value) => ({ value, label: r.freeTextItems[value] }))}
        />
        <p className="text-xs text-fg-muted max-w-2xl leading-relaxed">{r.freeTextItemsHint}</p>
      </div>

      <Toggle checked={rules.itemRequests} onChange={(itemRequests) => set({ itemRequests })} label={r.itemRequestsLabel} description={r.itemRequestsHint} />
      <Toggle checked={data.spellsAfterRest} onChange={(spellsAfterRest) => update({ spellsAfterRest })} label={r.spellsAfterRestLabel} description={r.spellsAfterRestHint} />

      <div className="space-y-2.5">
        <p className="text-sm font-medium text-fg">{r.unitsLabel}</p>
        <SegmentedControl<UnitChoice>
          label={r.unitsLabel}
          value={data.units}
          onChange={(units) => update({ units })}
          options={UNIT_CHOICES.map((value) => ({ value, label: r.units[value] }))}
        />
        <p className="text-xs text-fg-muted max-w-2xl leading-relaxed">{r.unitsHint}</p>
      </div>
    </div>
  );
}
