/**
 * First step of the level-up wizard: how many levels, the class that gains
 * each (with multiclassing) and what they bring.
 */
import { useState } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/advancing';
import { levelUpClassChoices, type LevelUpPlan } from '../../../lib/rules/srd521/advancement';
import { refKey, type RulesContent } from '../../../lib/rules/srd521/content';
import { formatMessage } from '../../../lib/ui/format';
import Alert from '../../base/Alert';
import NumberStepper from '../../base/NumberStepper';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import type { RulesLabels } from '../labels';
import { ChoiceHead, ChoiceList, ChoiceRow } from '../wizard/choice';
import type { Gain, ValueChange } from './gains';
import { GainRows, ValueRows } from './GainList';
import type { LevelInfo } from './plan';
import '../../../styles/level-up.css';

interface LevelStepProps {
  name: string;
  levels: readonly LevelInfo[];
  /** As many levels the character may gain */
  available: number;
  onCount: (count: number) => void;
  plan: LevelUpPlan;
  onChange: (plan: LevelUpPlan) => void;
  multiclass: boolean;
  inCampaign: boolean;
  /** What speaks against the chosen classes */
  problems: readonly string[];
  values: readonly ValueChange[];
  features: readonly Gain[];
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  pictured: boolean;
}

export default function LevelStep({ name, levels, available, onCount, plan, onChange, multiclass, inCampaign, problems, values, features, content, labels, dictionary, pictured }: LevelStepProps) {
  const t = dictionary.levelUp;
  const s = t.levelStep;
  const from = levels[0].level;
  const to = levels[levels.length - 1].level;
  const many = levels.length > 1;
  return (
    <div className="realm-level-step">
      <WizardStepHeader title={many ? formatMessage(s.titleMany, { from, to }) : formatMessage(s.title, { level: from })} description={many ? s.textMany : s.text} />
      {available > 1 && (
        <div className="realm-surface realm-level-count">
          <div className="min-w-0">
            <span className="block text-sm text-fg">{s.count}</span>
            <span className="block text-xs text-fg-secondary">{formatMessage(s.countText, { name, level: from - 1 + available })}</span>
          </div>
          <NumberStepper value={levels.length} min={1} max={available} onChange={onCount} label={s.count} decreaseLabel={s.decrease} increaseLabel={s.increase} />
        </div>
      )}
      {levels.map((info) => (
        <ClassChoice key={info.level} info={info} title={many ? formatMessage(s.classTitleOf, { level: info.level }) : s.classTitle} {...{ plan, onChange, multiclass, inCampaign, content, labels }} t={s} />
      ))}
      {problems.map((problem) => (
        <Alert key={problem} tone="warning">
          {problem}
        </Alert>
      ))}
      <section className="space-y-3" aria-label={s.valuesTitle}>
        <ChoiceHead title={s.valuesTitle} />
        <ValueRows rows={values} t={t} />
      </section>
      {features.length > 0 && (
        <section className="space-y-3" aria-label={s.featuresTitle}>
          <ChoiceHead title={s.featuresTitle} />
          <GainRows gains={features} content={content} labels={labels} dictionary={dictionary} pictured={pictured} plain />
        </section>
      )}
    </div>
  );
}

interface ClassChoiceProps extends Pick<LevelStepProps, 'plan' | 'onChange' | 'multiclass' | 'inCampaign' | 'content' | 'labels'> {
  info: LevelInfo;
  title: string;
  t: TranslationDictionary['levelUp']['levelStep'];
}

/** The character's classes and, behind one row, every other; nothing while there is only one way */
function ClassChoice({ info, title, plan, onChange, multiclass, inCampaign, content, labels, t }: ClassChoiceProps) {
  const [all, setAll] = useState(false);
  const choices = levelUpClassChoices(info.before, content, multiclass);
  if (choices.length < 2) return null;
  const chosen = refKey(plan.classes[info.index]);
  const levelOf = (ref: string) => info.resolvedBefore.classes.find((cls) => refKey(cls.ref) === refKey(ref))?.level ?? 0;
  const shown = all ? choices : choices.filter((ref) => levelOf(ref) > 0 || refKey(ref) === chosen);
  const select = (ref: string) => {
    if (refKey(ref) === chosen) return;
    // Later levels and the hit points of this level depend on the class
    const swaps = plan.swaps?.filter((swap) => swap.level !== info.index);
    onChange({
      ...plan,
      classes: plan.classes.map((value, index) => (index === info.index ? ref : value)),
      hitPoints: plan.hitPoints.map((value, index) => (index === info.index ? null : value)),
      ...(swaps ? { swaps } : {}),
    });
  };
  return (
    <section className="space-y-3" aria-label={title}>
      <ChoiceHead title={title} />
      <ChoiceList label={title} role="radio">
        {shown.map((ref) => {
          const entry = content.get('class', ref);
          const level = levelOf(ref);
          return (
            entry && (
              <ChoiceRow
                key={ref}
                role="radio"
                title={labels.text(entry.name)}
                origin={labels.origin(ref)}
                text={level === 0 ? t.newClass : formatMessage(t.classLevel, { level: level + 1 })}
                checked={refKey(ref) === chosen}
                onSelect={() => select(ref)}
              />
            )
          );
        })}
        {shown.length < choices.length && (
          <ChoiceRow
            key="new"
            role="radio"
            title={shown.some((ref) => levelOf(ref) === 0) ? t.otherClass : t.newClass}
            text={inCampaign ? t.newClassCampaign : t.newClassText}
            checked={false}
            onSelect={() => setAll(true)}
          />
        )}
      </ChoiceList>
    </section>
  );
}
