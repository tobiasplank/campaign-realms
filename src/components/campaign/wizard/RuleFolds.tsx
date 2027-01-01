/**
 * The rules for characters in this campaign (plan section 6.5) and its units
 * of measure, as parts that open one at a time (Folds.tsx). Creating a
 * campaign puts the first three together.
 */
import type { ReactNode } from 'react';
import Checkbox from '../../base/Checkbox';
import NumberStepper from '../../base/NumberStepper';
import Toggle from '../../base/Toggle';
import { countsAtOnce, fitPlayerAdvancement, playerAdvancementsFor } from '../../../lib/campaign/rules';
import { APPROVAL_MODES } from '../../../lib/campaign/approvalMode';
import { SUPPLIES, suppliesOff } from '../../../lib/campaign/supplyRules';
import { UNIT_CHOICES } from '../../../lib/campaign/units';
import { ABILITY_METHODS, ADVANCEMENTS, type AbilityMethod, type Advancement } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import ChoiceList from './ChoiceList';
import Folds, { type Fold } from './Folds';
import SetupRow from './SetupRow';
import type { CampaignFormData, CampaignFormProps, CampaignWizardText } from './types';
import '../../../styles/campaign-setup.css';

const HIGHER_LEVEL_DEFAULT = 3;
const HIGHER_LEVEL_MIN = 2;
const HIGHER_LEVEL_MAX = 20;

/** One line for each part, also for the overview of a new campaign */
export function ruleSummaries(data: CampaignFormData, t: CampaignWizardText) {
  const r = t.rules;
  const { rules } = data;
  const start = rules.maxStartingLevel > 1 ? formatMessage(r.summaries.levelUpTo, { level: rules.maxStartingLevel }) : r.summaries.level;
  return {
    methods: rules.abilityMethods.map((method) => r.methods[method]).join(', '),
    create: [start, rules.homebrew ? r.summaries.homebrewOn : r.summaries.homebrewOff].join(', '),
    approval: r.approval[data.approval],
    advancement: [r.advancement[rules.advancement], ...(playerAdvancementsFor(rules.advancement).length > 0 ? [r.playerAdvancement[rules.playerAdvancement]] : [])].join(', '),
    table: [...(data.spellsAfterRest ? [r.summaries.rest] : []), ...suppliesOff(data.supplies).map((supply) => r.summaries.uncounted[supply]), r.summaries.units[data.units]].join(', '),
  };
}

interface RuleFoldsProps extends CampaignFormProps {
  /** Stands below the choice that players enter experience points themselves */
  playerEntryNote?: ReactNode;
  /** Creating a campaign: three parts on one surface */
  short?: boolean;
  /** Everything stands open (phones in the settings) */
  open?: boolean;
}

export default function RuleFolds({ data, update, t, playerEntryNote, short = false, open = false }: RuleFoldsProps) {
  const r = t.rules;
  const rules = data.rules;
  const set = (patch: Partial<typeof rules>) => update({ rules: { ...rules, ...patch } });
  const summary = ruleSummaries(data, t);

  const toggleMethod = (method: AbilityMethod, checked: boolean) => set({ abilityMethods: ABILITY_METHODS.filter((candidate) => (candidate === method ? checked : rules.abilityMethods.includes(candidate))) });

  // Level 1 is the normal case; a higher starting level is an explicit option.
  const higherLevel = rules.maxStartingLevel > 1;
  const playerOptions = playerAdvancementsFor(rules.advancement);
  const setAdvancement = (advancement: Advancement) => set({ advancement, playerAdvancement: fitPlayerAdvancement(advancement, rules.playerAdvancement) });

  const methods = (
    <div role="group" aria-label={r.methodsLabel} className="realm-surface realm-setup-rows">
      {ABILITY_METHODS.map((method) => (
        <Checkbox key={method} checked={rules.abilityMethods.includes(method)} onChange={(checked) => toggleMethod(method, checked)} label={r.methods[method]} description={r.methodsHint[method]} />
      ))}
    </div>
  );
  const create = (
    <div className="realm-surface realm-setup-rows">
      <Toggle checked={higherLevel} onChange={(on) => set({ maxStartingLevel: on ? HIGHER_LEVEL_DEFAULT : 1 })} label={r.levelLabel} description={r.levelHint} />
      {higherLevel && (
        <SetupRow label={r.levelValueLabel}>
          <NumberStepper
            value={rules.maxStartingLevel}
            min={HIGHER_LEVEL_MIN}
            max={HIGHER_LEVEL_MAX}
            onChange={(maxStartingLevel) => set({ maxStartingLevel })}
            label={r.levelValueLabel}
            decreaseLabel={formatMessage(t.retention.less, { label: r.levelValueLabel })}
            increaseLabel={formatMessage(t.retention.more, { label: r.levelValueLabel })}
          />
        </SetupRow>
      )}
      <Toggle checked={rules.homebrew} onChange={(homebrew) => set({ homebrew })} label={r.homebrewLabel} description={r.homebrewHint} />
      <Toggle checked={rules.multiclass} onChange={(multiclass) => set({ multiclass })} label={r.multiclassLabel} description={r.multiclassHint} />
    </div>
  );
  const approval = (
    <ChoiceList label={r.approvalLabel} value={data.approval} onChange={(value) => update({ approval: value })} options={APPROVAL_MODES.map((value) => ({ value, label: r.approval[value], hint: r.approvalHint[value] }))} />
  );
  const playerHints = rules.advancement === 'xp' ? r.playerAdvancementHintXp : r.playerAdvancementHintMilestone;
  const advancement = (
    <div className="space-y-4">
      <ChoiceList label={r.advancementLabel} value={rules.advancement} onChange={setAdvancement} options={ADVANCEMENTS.map((value) => ({ value, label: r.advancement[value], hint: r.advancementHint[value] }))} />
      {playerOptions.length > 0 && (
        <div className="space-y-2">
          <p className="realm-field-label">{r.playerAdvancementLabel}</p>
          <ChoiceList
            label={r.playerAdvancementLabel}
            value={rules.playerAdvancement}
            onChange={(playerAdvancement) => set({ playerAdvancement })}
            options={playerOptions.map((value) => ({ value, label: r.playerAdvancement[value], hint: playerHints[value] }))}
          />
          {countsAtOnce(rules, { kind: 'xp' }) && playerEntryNote}
        </div>
      )}
    </div>
  );
  const table = (
    <div className="space-y-4">
      <div className="realm-surface realm-setup-rows">
        <Toggle checked={data.spellsAfterRest} onChange={(spellsAfterRest) => update({ spellsAfterRest })} label={r.spellsAfterRestLabel} description={r.spellsAfterRestHint} />
        {SUPPLIES.map((supply) => (
          <Toggle key={supply} checked={data.supplies[supply]} onChange={(on) => update({ supplies: { ...data.supplies, [supply]: on } })} label={r.supplies[supply].label} description={r.supplies[supply].hint} />
        ))}
        <Toggle checked={rules.itemRequests} onChange={(itemRequests) => set({ itemRequests })} label={r.itemRequestsLabel} description={r.itemRequestsHint} />
        <Toggle checked={rules.freeTextItems === 'everyone'} onChange={(on) => set({ freeTextItems: on ? 'everyone' : 'dm' })} label={r.freeTextItemsLabel} description={r.freeTextItemsHint} />
      </div>
      <div className="space-y-2">
        <p className="realm-field-label">{r.unitsLabel}</p>
        <ChoiceList label={r.unitsLabel} value={data.units} onChange={(units) => update({ units })} options={UNIT_CHOICES.map((value) => ({ value, label: r.units[value], hint: r.unitHints[value] }))} />
        <p className="realm-setup-note">{r.unitsHint}</p>
      </div>
    </div>
  );

  const last: Fold[] = [
    { key: 'advancement', title: r.groups.advancement, summary: summary.advancement, picture: 'event-level-up', content: advancement },
    { key: 'table', title: r.groups.table, summary: summary.table, picture: 'place-game-table', content: table },
  ];
  if (short) {
    const characters = (
      <div className="space-y-4">
        {([[r.methodsLabel, methods], [r.groups.create, create], [r.approvalLabel, approval]] as const).map(([label, part]) => (
          <div key={label} className="space-y-2">
            <p className="realm-field-label">{label}</p>
            {part}
          </div>
        ))}
      </div>
    );
    return <Folds rows folds={[{ key: 'characters', title: r.tabs.characters, summary: summary.methods ? formatMessage(r.summaries.both, { methods: summary.methods, start: summary.create }) : summary.create, content: characters }, ...last.map((fold) => ({ ...fold, picture: undefined }))]} />;
  }
  return (
    <Folds
      open={open}
      first="methods"
      folds={[
        { key: 'methods', title: r.methodsLabel, summary: summary.methods, picture: 'place-hearth', content: methods },
        { key: 'create', title: r.groups.create, summary: summary.create, picture: 'place-study', content: create },
        { key: 'approval', title: r.groups.approval, summary: summary.approval, picture: 'place-letters', content: approval },
        ...last,
      ]}
    />
  );
}
