/**
 * "Persona" tab: background and alignment, the story fields (appearance,
 * personality, ideals, bonds, flaws, backstory, secrets) and the notes of
 * the sheet.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import { STORY_FIELDS, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import type { RulesLabels } from '../labels';

interface PersonaTabProps {
  build: CharacterBuild | null;
  story: CharacterStorySection | null;
  notes: string;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

const heading = 'font-serif font-bold text-heading mb-2';

export default function PersonaTab({ build, story, notes, labels, dictionary }: PersonaTabProps) {
  const t = dictionary.characters.sheet;
  const view = dictionary.characters.view;
  const fieldLabels = dictionary.characterWizard.detailsStep.fields;
  const facts: [string, string][] = [
    [t.background, labels.entry('background', build?.background)],
    [t.alignment, build?.alignment ? dictionary.rules.alignments[build.alignment] : ''],
  ];
  const known = facts.filter(([, value]) => value);
  const fields = story ? STORY_FIELDS.filter((field) => story.fields[field].trim()) : [];

  return (
    <div className="space-y-6">
      {known.length > 0 && (
        <dl className="grid gap-2 sm:grid-cols-2">
          {known.map(([term, value]) => (
            <div key={term} className="rounded-lg border border-line-subtle bg-surface-sunken/60 px-3 py-2">
              <dt className="text-2xs text-fg-muted">{term}</dt>
              <dd className="text-sm font-semibold text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      <section>
        <h3 className={heading}>{view.storyHeading}</h3>
        {fields.length > 0 && story ? (
          <dl className="space-y-3">
            {fields.map((field) => (
              <div key={field}>
                <dt className="text-2xs font-semibold text-fg-muted">{fieldLabels[field]}</dt>
                <dd className="text-sm text-fg-secondary whitespace-pre-line">{story.fields[field]}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-fg-muted">{view.noStory}</p>
        )}
      </section>

      {notes.trim() && (
        <section>
          <h3 className={heading}>{view.notesHeading}</h3>
          <p className="text-sm text-fg-secondary whitespace-pre-line">{notes}</p>
        </section>
      )}
    </div>
  );
}
