/**
 * The longer texts of the person, at the end of the features tab (redesign,
 * stage 6): the story as text to read (backstory first, then appearance,
 * personality, ideals, bonds and flaws), the secrets on their own, the
 * player's play notes (play state: no DM approval, only the owner reads them)
 * and the notes of the sheet.
 */
import type { ReactNode } from 'react';
import Icon from '../../base/Icon';
import TextField from '../../base/TextField';
import { PLAY_NOTES_MAX } from '../../../lib/play/state';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { STORY_FIELDS, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import '../../../styles/sheet.css';

interface PersonaStoryProps {
  story: CharacterStorySection | null;
  notes: string;
  dictionary: TranslationDictionary;
  /** Editable play notes of a complete character */
  playNotes?: { value: string; onChange: (value: string) => void; max?: number };
  /** NPC pages: the story with fields of its own, changed in place, and who reads the notes */
  persona?: SheetPersona;
}

export interface SheetPersona {
  story: ReactNode;
  notesHint: string;
}

const heading = 'realm-sheet-title';
const prose = 'break-words font-serif text-base leading-relaxed text-fg-secondary whitespace-pre-line';
/** The secrets have a heading of their own */
const TOLD = ['backstory', ...STORY_FIELDS.filter((field) => field !== 'backstory' && field !== 'secrets')] as const;

export default function PersonaStory({ story, notes, dictionary, playNotes, persona }: PersonaStoryProps) {
  const view = dictionary.characters.view;
  const fieldLabels = dictionary.characterWizard.detailsStep.fields;
  const visible = useSearchFilter();
  const shows = useSearchModule();
  const c = dictionary.characters.conditions;
  const fields = story ? TOLD.filter((field) => story.fields[field].trim() && visible(searchId.story(field))) : [];
  const secrets = story && visible(searchId.story('secrets')) ? story.fields.secrets.trim() : '';

  return (
    <>
      {persona?.story}
      {!persona && shows('story') && (fields.length > 0 || !secrets) && (
        <section>
          <h3 className={heading}>{view.storyHeading}</h3>
          {fields.length > 0 && story ? (
            <dl className="space-y-3">
              {fields.map((field) => (
                <div key={field}>
                  {/* The backstory is the story itself */}
                  <dt className={field === 'backstory' ? 'sr-only' : 'text-2xs font-semibold text-fg'}>{fieldLabels[field]}</dt>
                  <dd className={prose}>{story.fields[field]}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-fg-muted">{view.noStory}</p>
          )}
        </section>
      )}
      {!persona && secrets && (
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h3 className={heading}>{fieldLabels.secrets}</h3>
            <span className="inline-flex items-center gap-1.5 text-2xs text-fg-muted">
              <Icon name="eye-off" />
              {view.secretsHidden}
            </span>
          </div>
          <p className={prose}>{secrets}</p>
        </section>
      )}

      {playNotes && visible(searchId.playNotes) && (
        <section>
          <h3 className={heading}>{c.playNotes}</h3>
          <TextField
            label={c.playNotes}
            hideLabel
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
          <p className={prose}>{notes}</p>
        </section>
      )}
    </>
  );
}
