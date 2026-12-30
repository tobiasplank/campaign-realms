/**
 * The person of a character (redesign, stage 6): name, portrait, alignment,
 * profile (physical characteristics, lifestyle and faith), story and notes.
 * Only the name is needed. Of the story the background stands open, the other
 * parts are rows that open to write in. Commoners with class levels, who have
 * no such step, choose the alignment in one of its own.
 */
import { useId, useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import WizardStepHeader from '../../base/wizard/WizardStepHeader';
import { ALIGNMENTS } from '../../../lib/rules/srd521/types';
import { LIFESTYLES, LIMITS, PROFILE_FIELDS, STORY_FIELDS, type CharacterProfile, type Lifestyle } from '../../../lib/rules/srd521/parse';
import { chooseByArrow } from '../../../lib/ui/choice-group';
import { ChoiceHead } from './choice';
import PortraitChoice from './PortraitChoice';
import type { StepProps } from './types';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../styles/choice.css';

function AlignmentChoice({ data, update, dictionary, t }: Pick<StepProps, 'data' | 'update' | 'dictionary' | 't'>) {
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

/** A part of the story as a row: its beginning, or a plus while nothing stands there; it opens to write in */
function StoryRow({ label, value, onChange, maxLength }: { label: string; value: string; onChange: (value: string) => void; maxLength: number }) {
  const [open, setOpen] = useState(false);
  const field = useId();
  return (
    <li>
      <button type="button" className="realm-choice-fold" aria-expanded={open} aria-controls={field} onClick={() => setOpen(!open)}>
        <span className="shrink-0">{label}</span>
        <span className="min-w-0 flex-1 truncate text-right text-xs text-fg-secondary">{open ? '' : value}</span>
        <Icon name={open ? 'chevron-up' : value.trim() ? 'chevron-down' : 'plus'} className="shrink-0 text-fg-secondary" />
      </button>
      <div id={field} hidden={!open} className="pb-3">
        {open && <TextField label={label} hideLabel value={value} onChange={onChange} rows={4} maxLength={maxLength} />}
      </div>
    </li>
  );
}

export function StepDetails(props: StepProps) {
  const { data, update, dictionary, t: tw, playerOnly } = props;
  const t = tw.detailsStep;
  const storyHidden = playerOnly?.story;

  const profile: CharacterProfile = data.profile ?? {};
  const setProfile = (patch: Partial<CharacterProfile>) => update({ profile: { ...profile, ...patch } });
  const lifestyleOptions: { value: Lifestyle | ''; label: string }[] = [
    { value: '', label: t.lifestyleNone },
    ...LIFESTYLES.map((value) => ({ value, label: dictionary.rules.lifestyles[value] })),
  ];
  const notes = <StoryRow label={t.notes} value={data.notes} onChange={(value) => update({ notes: value })} maxLength={LIMITS.notes} />;

  return (
    <div className="space-y-8">
      <WizardStepHeader title={t.title} description={t.text} />

      <TextField label={t.name} value={data.name} onChange={(name) => update({ name })} placeholder={t.namePlaceholder} maxLength={LIMITS.name} required className="realm-choice-name" />

      {!playerOnly && <PortraitChoice {...props} />}

      <div className="realm-choice-person">
        <div className="space-y-8">
          <section className="space-y-3" aria-label={tw.alignmentStep.title}>
            <ChoiceHead title={tw.alignmentStep.title} />
            <AlignmentChoice {...props} />
          </section>

          {!storyHidden && (
            <section className="space-y-3" aria-label={t.profileTitle}>
              <ChoiceHead title={t.profileTitle}>
                <span className="text-xs text-fg-secondary">{t.profileHint}</span>
              </ChoiceHead>
              <div className="grid grid-cols-2 gap-x-3 gap-y-4">
                {PROFILE_FIELDS.map((field) => (
                  <TextField key={field} label={t.profile[field]} value={profile[field] ?? ''} onChange={(value) => setProfile({ [field]: value })} maxLength={LIMITS.profileField} />
                ))}
              </div>
              <SelectField
                label={t.profile.lifestyle}
                value={profile.lifestyle ?? ''}
                options={lifestyleOptions}
                onChange={(value) => setProfile({ lifestyle: value === '' ? undefined : value })}
              />
            </section>
          )}
        </div>

        <section className="space-y-3" aria-label={t.storyTitle}>
          <ChoiceHead title={t.storyTitle} />
          {storyHidden ? (
            <p className="text-sm text-fg-secondary">{playerOnly.story}</p>
          ) : (
            <>
              <p className="flex gap-2 text-xs text-fg-secondary">
                <Icon name="lock" className="mt-0.5 shrink-0" />
                {t.storyHint}
              </p>
              <TextField label={t.fields.backstory} hideLabel value={data.story.backstory} onChange={(backstory) => update({ story: { ...data.story, backstory } })} rows={5} maxLength={LIMITS.storyField} />
            </>
          )}
          <ul className="realm-surface realm-list-rule px-4">
            {!storyHidden &&
              STORY_FIELDS.filter((field) => field !== 'backstory').map((field) => (
                <StoryRow key={field} label={t.fields[field]} value={data.story[field]} onChange={(value) => update({ story: { ...data.story, [field]: value } })} maxLength={LIMITS.storyField} />
              ))}
            {notes}
          </ul>
        </section>
      </div>
    </div>
  );
}
