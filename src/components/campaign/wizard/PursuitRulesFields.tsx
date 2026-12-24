/**
 * The campaign's numbers for pursuits (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 2, house rule): every default can be changed and set back. A line below
 * says how pursuits usually end with these numbers.
 */
import { useMemo, type ReactNode } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import NumberStepper from '../../base/NumberStepper';
import SegmentedControl from '../../base/SegmentedControl';
import Tag from '../../base/Tag';
import Toggle from '../../base/Toggle';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/base';
import '../../../i18n/parts/campaignWizard';
import { pursuitOdds } from '../../../lib/encounters/pursuitOdds';
import { DEFAULT_PURSUIT_RULES, RULE_RANGES, SPRINT_BASE_MAX, type NumberRule, type PursuitRules } from '../../../lib/encounters/pursuitRules';
import { formatMessage } from '../../../lib/ui/format';
import { formatMeasure } from '../../../lib/ui/units';

/** Feet show as a measure, checks as a DC, rounds as a plain number */
const GROUPS: readonly { key: 'start' | 'sprint' | 'obstacles' | 'escape'; rules: readonly { rule: NumberRule; as: 'feet' | 'dc' | 'number' }[] }[] = [
  { key: 'start', rules: [{ rule: 'near', as: 'feet' }, { rule: 'medium', as: 'feet' }, { rule: 'far', as: 'feet' }] },
  { key: 'sprint', rules: [{ rule: 'pushDc', as: 'dc' }, { rule: 'pushFeet', as: 'feet' }, { rule: 'strainDc', as: 'dc' }, { rule: 'breathless', as: 'feet' }] },
  { key: 'obstacles', rules: [{ rule: 'complicationDc', as: 'dc' }, { rule: 'complicationLoss', as: 'feet' }] },
  { key: 'escape', rules: [{ rule: 'escapeRound', as: 'number' }, { rule: 'escapeFeet', as: 'feet' }] },
];

/** A fixed number of free sprints starts where most tables would put it */
const FIXED_SPRINTS = 3;

/** Same dice every time, so the line only changes when a number does */
function steadyDice(): () => number {
  let state = 20261224;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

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
    <div key={label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold text-fg">{label}</p>
        <p className="text-xs text-fg-muted">{hint}</p>
        {reset && (
          <button type="button" className="realm-details-link mt-1" onClick={reset.run}>
            {formatMessage(t.reset, { value: reset.standard })}
          </button>
        )}
      </div>
      {control}
    </div>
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
    <div className="flex flex-wrap items-center gap-3">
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

  return (
    <section className="space-y-4 border-t border-line-subtle pt-6" aria-labelledby="pursuit-rules">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="pursuit-rules" className="text-base font-semibold text-heading">
          {t.title}
        </h3>
        <Tag variant="gold">{houseRule}</Tag>
        {changed && (
          <Button size="sm" variant="ghost" icon="rotate-ccw" className="ml-auto" onClick={() => onChange({ ...DEFAULT_PURSUIT_RULES })}>
            {t.resetAll}
          </Button>
        )}
      </div>
      <p className="text-sm text-fg-secondary">{t.intro}</p>
      <p className="flex gap-2 rounded-lg border border-line bg-surface-sunken p-3 text-sm text-fg-secondary" role="status">
        <Icon name="info" className="mt-1 shrink-0 text-accent" />
        <span>{formatMessage(t.odds, { distance: formatMeasure(rules.medium, 'foot', lang), one: odds[0], four: odds[1] })}</span>
      </p>
      {GROUPS.map(({ key, rules: list }) => (
        <div key={key} role="group" aria-labelledby={`pursuit-${key}`}>
          <h4 id={`pursuit-${key}`} className="text-xs font-semibold text-fg-muted">
            {t.groups[key]}
          </h4>
          <div className="divide-y divide-line-subtle">
            {key === 'sprint' && sprintBase}
            {list.map(number)}
            {key === 'escape' && (
              <Toggle className="py-3" checked={rules.sprintGrab} onChange={(sprintGrab) => onChange({ ...rules, sprintGrab })} label={t.rules.sprintGrab.label} description={t.rules.sprintGrab.hint} />
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
