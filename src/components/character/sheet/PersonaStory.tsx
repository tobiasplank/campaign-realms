/**
 * The longer texts of the person, below the features in their tab (redesign,
 * stage 6): the story fields (appearance, personality, ideals, bonds, flaws,
 * backstory, secrets) as tiles, the player's own play notes (play state: no DM
 * approval, only the owner reads them) and the notes of the sheet.
 */
import type { ReactNode } from 'react';
import TextField from '../../base/TextField';
import { PLAY_NOTES_MAX } from '../../../lib/play/state';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { STORY_FIELDS, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import '../../../styles/play.css';

interface PersonaStoryProps {
  story: CharacterStorySection | null;
  notes: string;
  dictionary: TranslationDictionary;
  /** Editable play notes of a complete character */
  playNotes?: { value: string; onChange: (value: string) => void; max?: number };
  /** NPC pages: the story as tiles of their own, changed in place, and who reads the notes */
  persona?: SheetPersona;
}

export interface SheetPersona {
  story: ReactNode;
  notesHint: string;
}

const heading = 'font-serif font-bold text-heading mb-2';

export default function PersonaStory({ story, notes, dictionary, playNotes, persona }: PersonaStoryProps) {
  const view = dictionary.characters.view;
  const fieldLabels = dictionary.characterWizard.detailsStep.fields;
  const visible = useSearchFilter();
  const shows = useSearchModule();
  const c = dictionary.characters.conditions;
  const fields = story ? STORY_FIELDS.filter((field) => story.fields[field].trim() && visible(searchId.story(field))) : [];

  return (
    <div className="space-y-6">
      {persona?.story}
      {!persona && shows('story') && (
      <section>
        <h3 className={heading}>{view.storyHeading}</h3>
        {fields.length > 0 && story ? (
          <dl className="grid gap-3 sm:grid-cols-2">
            {fields.map((field) => (
              // Long texts (backstory, appearance) take the full width
              <div key={field} className={`realm-tile px-3 py-2${story.fields[field].length > 160 ? ' sm:col-span-2' : ''}`}>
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
            maxLength={playNotes.max ?? PLAY_NOTES_MAX}
            placeholder={c.playNotesPlaceholder}
            hint={persona?.notesHint ?? c.playNotesHint}
          />
        </section>
      )}

      {notes.trim() && visible(searchId.notes) && (
        <section>
          <h3 className={heading}>{playNotes ? c.sheetNotes : view.notesHeading}</h3>
          <p className="realm-tile px-3 py-2 text-sm text-fg-secondary whitespace-pre-line">{notes}</p>
        </section>
      )}
    </div>
  );
}
