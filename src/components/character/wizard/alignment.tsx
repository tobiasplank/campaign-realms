/** The nine alignments and none: a part of the person (StepDetails.tsx), and a step of its own for commoners with class levels */
import Button from '../../base/Button';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { ALIGNMENTS } from '../../../lib/rules/srd521/types';
import { chooseByArrow } from '../../../lib/ui/choice-group';
import type { StepProps } from './types';
import '../../../i18n/parts/characters';
import '../../../styles/choice.css';

export function AlignmentChoice({ data, update, dictionary, t }: Pick<StepProps, 'data' | 'update' | 'dictionary' | 't'>) {
  const names = dictionary.rules.alignments;
  const { alignment: chosen } = data.build;
  return (
    <div className="space-y-1">
      <div role="radiogroup" aria-label={t.alignmentStep.title} className="realm-surface realm-choice-nine">
        {ALIGNMENTS.map((alignment) => (
          <button key={alignment} type="button" role="radio" aria-checked={chosen === alignment} onClick={() => update({ build: { ...data.build, alignment } })} onKeyDown={chooseByArrow}>
            <span className={chosen === alignment ? 'realm-chosen' : undefined}>{names[alignment]}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <p className="text-xs text-fg-secondary">{t.alignmentStep.hint}</p>
        <Button size="sm" aria-pressed={chosen === null} disabled={chosen === null} onClick={() => update({ build: { ...data.build, alignment: null } })}>
          {names.none}
        </Button>
      </div>
    </div>
  );
}

export function StepAlignment(props: StepProps) {
  return (
    <div className="space-y-6">
      <WizardStepHeader title={props.t.alignmentStep.title} />
      <AlignmentChoice {...props} />
    </div>
  );
}
