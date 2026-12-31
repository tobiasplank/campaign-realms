/**
 * The campaign's numbers for pursuits (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 2, house rule): every default can be changed and set back. A line below
 * says how pursuits usually end with these numbers.
 */
import { useMemo, type ReactNode } from 'react';
import Button from '../../base/Button';
import NumberStepper from '../../base/NumberStepper';
import SegmentedControl from '../../base/SegmentedControl';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaignWizard';
import { pursuitOdds, steadyDice } from '../../../lib/encounters/pursuitOdds';
import { DEFAULT_PURSUIT_RULES, RULE_RANGES, SPRINT_BASE_MAX, type NumberRule, type PursuitRules } from '../../../lib/encounters/pursuitRules';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure } from '../../../lib/ui/units';
import Folds from './Folds';
import SetupRow from './SetupRow';
import '../../../styles/campaign-setup.css';

/** Feet show as a measure, checks as a DC, rounds as a plain number */
const GROUPS: readonly { key: 'start' | 'sprint' | 'obstacles' | 'escape'; rules: readonly { rule: NumberRule; as: 'feet' | 'dc' | 'number' }[] }[] = [
  { key: 'start', rules: [{ rule: 'near', as: 'feet' }, { rule: 'medium', as: 'feet' }, { rule: 'far', as: 'feet' }] },
  { key: 'sprint', rules: [{ rule: 'pushDc', as: 'dc' }, { rule: 'pushFeet', as: 'feet' }, { rule: 'strainDc', as: 'dc' }, { rule: 'breathless', as: 'feet' }] },
  { key: 'obstacles', rules: [{ rule: 'complicationDc', as: 'dc' }, { rule: 'complicationLoss', as: 'feet' }] },
  { key: 'escape', rules: [{ rule: 'escapeRound', as: 'number' }, { rule: 'escapeFeet', as: 'feet' }] },
];

/** A fixed number of free sprints starts where most tables would put it */
const FIXED_SPRINTS = 3;

interface Props {
  lang: Locale;
  rules: PursuitRules;
  onChange: (rules: PursuitRules) => void;
}

export default function PursuitRulesFields({ lang, rules, onChange }: Props) {
  const t = getTranslations(lang).campaignWizard.modules.pursuitRules;
  const houseRule = getTranslations(lang).ui.houseRule;
  const changed = Object.entries(rules).some(([key, value]) => Object.entries(DEFAULT_PURSUIT_RULES).some(([name, standard]) => name === key && standard !== value));
  const odds = useMemo(() => [1, 4].map((pursuers) => Math.round(pursuitOdds({ rules, distance: rules.medium, pursuers, random: steadyDice() }).caught * 10)), [rules]);

  const show = (value: number, as: 'feet' | 'dc' | 'number') => (as === 'feet' ? formatMeasure(value, 'foot', lang) : as === 'dc' ? formatMessage(t.dc, { value }) : String(value));

  const row = (label: string, hint: string, control: ReactNode, reset: { standard: string; run: () => void } | null) => (
    <SetupRow
      key={label}
      label={label}
      hint={hint}
      below={
        reset && (
          <button type="button" className="realm-details-link" onClick={reset.run}>
            {formatMessage(t.reset, { value: reset.standard })}
          </button>
        )
      }
    >
      {control}
    </SetupRow>
  );

  const number = ({ rule, as }: { rule: NumberRule; as: 'feet' | 'dc' | 'number' }) => {
    const { label, hint } = t.rules[rule];
    const standard = DEFAULT_PURSUIT_RULES[rule];
    return row(
      label,
      hint,
      <NumberStepper
        {...RULE_RANGES[rule]}
        value={rules[rule]}
        onChange={(value) => onChange({ ...rules, [rule]: value })}
        label={label}
        decreaseLabel={formatMessage(t.less, { label })}
        increaseLabel={formatMessage(t.more, { label })}
        format={(value) => show(value, as)}
      />,
      rules[rule] === standard ? null : { standard: show(standard, as), run: () => onChange({ ...rules, [rule]: standard }) },
    );
  };

  const fixed = rules.sprintBase === 'proficiency' ? null : rules.sprintBase;
  const sprintBase = row(
    t.rules.sprintBase.label,
    t.rules.sprintBase.hint,
    <div className="flex flex-wrap items-center justify-end gap-3">
      <SegmentedControl
        options={[
          { value: 'proficiency', label: t.sprintProficiency },
          { value: 'fixed', label: t.sprintFixed },
        ]}
        value={fixed === null ? 'proficiency' : 'fixed'}
        onChange={(value) => onChange({ ...rules, sprintBase: value === 'fixed' ? (fixed ?? FIXED_SPRINTS) : 'proficiency' })}
        label={t.rules.sprintBase.label}
      />
      {fixed !== null && (
        <NumberStepper
          value={fixed}
          min={0}
          max={SPRINT_BASE_MAX}
          onChange={(value) => onChange({ ...rules, sprintBase: value })}
          label={t.sprintFixed}
          decreaseLabel={formatMessage(t.less, { label: t.sprintFixed })}
          increaseLabel={formatMessage(t.more, { label: t.sprintFixed })}
        />
      )}
    </div>,
    null,
  );

  const summaries: Record<(typeof GROUPS)[number]['key'], string> = {
    start: formatMessage(t.summaries.start, { near: show(rules.near, 'feet'), medium: show(rules.medium, 'feet'), far: show(rules.far, 'feet') }),
    sprint: formatMessage(t.summaries.sprint, { dc: show(rules.pushDc, 'dc'), gain: show(rules.pushFeet, 'feet') }),
    obstacles: formatMessage(t.summaries.obstacles, { dc: show(rules.complicationDc, 'dc'), loss: show(rules.complicationLoss, 'feet') }),
    escape: formatMessage(t.summaries.escape, { round: rules.escapeRound, distance: show(rules.escapeFeet, 'feet') }),
  };

  return (
    <section className="space-y-3" aria-labelledby="pursuit-rules">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 id="pursuit-rules" className="realm-setup-heading">
          {t.title}
        </h3>
        <Tag variant="gold">{houseRule}</Tag>
      </div>
      <p className="realm-setup-note">{t.intro}</p>
      <Folds
        rows
        level={4}
        folds={GROUPS.map(({ key, rules: list }) => ({
          key,
          title: t.groups[key],
          summary: summaries[key],
          content: (
            <div className="realm-setup-rows">
              {key === 'sprint' && sprintBase}
              {list.map(number)}
              {key === 'escape' && <Toggle checked={rules.sprintGrab} onChange={(sprintGrab) => onChange({ ...rules, sprintGrab })} label={t.rules.sprintGrab.label} description={t.rules.sprintGrab.hint} />}
            </div>
          ),
        }))}
      />
      <div role="status">
        <p className="realm-field-label">{t.meaning}</p>
        <p className="realm-setup-note">{formatMessage(t.odds, { distance: formatMeasure(rules.medium, 'foot', lang), one: odds[0], four: odds[1] })}</p>
      </div>
      <p className="realm-setup-note">{t.running}</p>
      {changed && (
        <Button size="sm" variant="ghost" icon="rotate-ccw" onClick={() => onChange({ ...DEFAULT_PURSUIT_RULES })}>
          {t.resetAll}
        </Button>
      )}
    </section>
  );
}
