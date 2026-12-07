/**
 * "Persona" tab: background and alignment, the story fields (appearance,
 * personality, ideals, bonds, flaws, backstory, secrets), the player's own
 * play notes (play state: no DM approval, only the owner reads them) and
 * the notes of the sheet.
 */
import TextField from '../../base/TextField';
import { PLAY_NOTES_MAX } from '../../../lib/play/state';
import type { TranslationDictionary } from '../../../i18n/en';
import { STORY_FIELDS, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';

interface PersonaTabProps {
  build: CharacterBuild | null;
  story: CharacterStorySection | null;
  notes: string;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Editable play notes of a complete character */
  playNotes?: { value: string; onChange: (value: string) => void };
}

const heading = 'font-serif font-bold text-heading mb-2';

export default function PersonaTab({ build, story, notes, labels, dictionary, playNotes }: PersonaTabProps) {
  const t = dictionary.characters.sheet;
  const view = dictionary.characters.view;
  const fieldLabels = dictionary.characterWizard.detailsStep.fields;
  const visible = useSearchFilter();
  const shows = useSearchModule();
  const c = dictionary.characters.conditions;
  const facts: [string, string, string][] = [
    [searchId.fact('background'), t.background, labels.entry('background', build?.background)],
    [searchId.fact('alignment'), t.alignment, build?.alignment ? dictionary.rules.alignments[build.alignment] : ''],
  ];
  const known = facts.filter(([id, , value]) => value && visible(id));
  const fields = story ? STORY_FIELDS.filter((field) => story.fields[field].trim() && visible(searchId.story(field))) : [];

  return (
    <div className="space-y-6">
      {known.length > 0 && (
        <dl className="grid gap-2 sm:grid-cols-2">
          {known.map(([id, term, value]) => (
            <div key={id} className="rounded-lg border border-line-subtle bg-surface-sunken/60 px-3 py-2">
              <dt className="text-2xs text-fg-muted">{term}</dt>
              <dd className="text-sm font-semibold text-fg">
                {value}
                <SearchAlias id={id} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      {shows('story') && (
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
      )}

      {playNotes && visible(searchId.playNotes) && (
        <section>
          <TextField
            label={c.playNotes}
            value={playNotes.value}
            onChange={playNotes.onChange}
            rows={6}
            maxLength={PLAY_NOTES_MAX}
            placeholder={c.playNotesPlaceholder}
            hint={c.playNotesHint}
          />
        </section>
      )}

      {notes.trim() && visible(searchId.notes) && (
        <section>
          <h3 className={heading}>{playNotes ? c.sheetNotes : view.notesHeading}</h3>
          <p className="text-sm text-fg-secondary whitespace-pre-line">{notes}</p>
        </section>
      )}
    </div>
  );
}
