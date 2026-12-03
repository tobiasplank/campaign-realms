/**
 * Content-choice steps of the character wizard: class, class options,
 * background, species and languages. Choosing a new class, background or
 * species drops the picks that belonged to the previous one.
 */
import OptionCard from '../../base/OptionCard';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { formatMessage } from '../../../lib/ui/format';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import ChoiceSlots from './ChoiceSlots';
import type { StepProps } from './types';

function withoutChoices(build: CharacterBuild, prefix: string): CharacterBuild['choices'] {
  return Object.fromEntries(Object.entries(build.choices).filter(([id]) => !id.startsWith(prefix)));
}

export function StepClass(props: StepProps) {
  const { data, update, content, labels, t } = props;
  const select = (ref: string) => {
    if (ref === data.build.class) return;
    update({ build: { ...data.build, class: ref, choices: withoutChoices(data.build, 'class.') } });
  };
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.classStep.title} description={t.classStep.text} />
      <div role="radiogroup" aria-label={t.classStep.title} className="grid gap-3 sm:grid-cols-2">
        {content.list('class').map((entry) => {
          const data = entry.data;
          const primary = data.primaryAbilities.abilities.map(labels.ability).join(data.primaryAbilities.mode === 'any' ? ' / ' : ', ');
          return (
            <OptionCard
              key={entry.ref}
              title={labels.text(entry.name)}
              checked={props.data.build.class === entry.ref}
              onSelect={() => select(entry.ref)}
              badge={formatMessage(t.classStep.hitDie, { die: data.hitDie })}
              description={formatMessage(t.classStep.primary, { abilities: primary })}
            >
              <span className="block text-2xs text-fg-faint">
                {formatMessage(t.classStep.saves, { abilities: data.savingThrows.map(labels.ability).join(', ') })}
              </span>
            </OptionCard>
          );
        })}
      </div>
    </div>
  );
}

export function StepClassOptions(props: StepProps) {
  const { resolved, t } = props;
  const slots = resolved.slots.filter((slot) => slot.source === 'class');
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.classOptionsStep.title} description={t.classOptionsStep.text} />
      {slots.length === 0 ? <p className="text-sm text-fg-muted">{t.classOptionsStep.none}</p> : <ChoiceSlots {...props} slots={slots} />}
    </div>
  );
}

export function StepBackground(props: StepProps) {
  const { data, update, content, resolved, labels, t } = props;
  const select = (ref: string) => {
    if (ref === data.build.background) return;
    update({ build: { ...data.build, background: ref, backgroundBonus: {}, choices: withoutChoices(data.build, 'background.') } });
  };
  const slots = resolved.slots.filter((slot) => slot.source === 'background');
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.originStep.title} description={t.originStep.text} />
      <div role="radiogroup" aria-label={t.originStep.title} className="grid gap-3 sm:grid-cols-2">
        {content.list('background').map((entry) => (
          <OptionCard
            key={entry.ref}
            title={labels.text(entry.name)}
            checked={data.build.background === entry.ref}
            onSelect={() => select(entry.ref)}
            description={formatMessage(t.originStep.feat, { feat: labels.entry('feat', content.resolve('feat', entry.data.feat.feat)) })}
          >
            <span className="block text-2xs text-fg-faint">
              {formatMessage(t.originStep.abilities, { abilities: entry.data.abilityScores.map(labels.abilityShort).join(', ') })}
            </span>
            <span className="block text-2xs text-fg-faint">
              {formatMessage(t.originStep.skills, { skills: entry.data.skills.map(labels.skill).join(', ') })}
            </span>
          </OptionCard>
        ))}
      </div>
      {slots.length > 0 && (
        <div className="space-y-4 pt-2 border-t border-line-subtle">
          <h3 className="font-serif font-bold text-heading">{t.originStep.choicesTitle}</h3>
          <ChoiceSlots {...props} slots={slots} />
        </div>
      )}
    </div>
  );
}

export function StepSpecies(props: StepProps) {
  const { data, update, content, resolved, labels, t } = props;
  const select = (ref: string) => {
    if (ref === data.build.species) return;
    update({ build: { ...data.build, species: ref, choices: withoutChoices(data.build, 'species.') } });
  };
  const slots = resolved.slots.filter((slot) => slot.source === 'species');
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.speciesStep.title} description={t.speciesStep.text} />
      <div role="radiogroup" aria-label={t.speciesStep.title} className="grid gap-3 sm:grid-cols-2">
        {content.list('species').map((entry) => (
          <OptionCard
            key={entry.ref}
            title={labels.text(entry.name)}
            checked={data.build.species === entry.ref}
            onSelect={() => select(entry.ref)}
            description={[
              entry.data.sizes.map((size) => props.dictionary.rules.sizes[size]).join(' / '),
              formatMessage(t.speciesStep.speed, { speed: entry.data.speed }),
              entry.data.darkvision ? formatMessage(t.speciesStep.darkvision, { range: entry.data.darkvision }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ))}
      </div>
      {slots.length > 0 && (
        <div className="space-y-4 pt-2 border-t border-line-subtle">
          <h3 className="font-serif font-bold text-heading">{t.speciesStep.choicesTitle}</h3>
          <ChoiceSlots {...props} slots={slots} />
        </div>
      )}
    </div>
  );
}

export function StepLanguages(props: StepProps) {
  const { resolved, t } = props;
  return (
    <div className="space-y-6">
      <WizardStepHeader title={t.languagesStep.title} description={t.languagesStep.text} />
      <ChoiceSlots {...props} slots={resolved.slots.filter((slot) => slot.source === 'languages')} />
    </div>
  );
}
