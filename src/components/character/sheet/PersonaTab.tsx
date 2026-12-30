/**
 * "Persona" tab: background and alignment as tiles (the background opens its
 * rules text like the cards of the other tabs) and the profile facts
 * (physical characteristics, lifestyle, faith), the story fields
 * (appearance, personality, ideals, bonds, flaws, backstory, secrets) as
 * tiles, the player's own play notes (play state: no DM approval, only the
 * owner reads them) and the notes of the sheet.
 */
import { useCallback, useState, type ReactNode } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import RulesText from '../../base/RulesText';
import TextField from '../../base/TextField';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { formatMessage } from '../../../lib/ui/format';
import { InfoMarker } from './InfoDot';
import { PLAY_NOTES_MAX } from '../../../lib/play/state';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { STORY_FIELDS, type CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { profileFacts } from './profileFacts';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import '../../../styles/play.css';

interface PersonaTabProps {
  build: CharacterBuild | null;
  content: RulesContent;
  story: CharacterStorySection | null;
  notes: string;
  labels: RulesLabels;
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

export default function PersonaTab({ build, content, story, notes, labels, dictionary, playNotes, persona }: PersonaTabProps) {
  const t = dictionary.characters.sheet;
  const view = dictionary.characters.view;
  const fieldLabels = dictionary.characterWizard.detailsStep.fields;
  const visible = useSearchFilter();
  const shows = useSearchModule();
  const c = dictionary.characters.conditions;
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const background = build?.background ? content.get('background', build.background) : null;
  const backgroundText = background ? labels.text(background.description) : '';
  const origin = dictionary.characterWizard.originStep;
  // What the background gives by the rules (SRD backgrounds have no text of their own)
  const backgroundFacts = background
    ? [
        formatMessage(origin.abilities, { abilities: background.data.abilityScores.map(labels.abilityShort).join(', ') }),
        // A feat choice shows the feat the character took
        build?.choices['background.feat']?.[0]
          ? formatMessage(origin.feat, { feat: labels.entry('feat', build.choices['background.feat'][0]) })
          : labels.backgroundFeat(background.data),
        formatMessage(origin.skills, { skills: background.data.skills.map(labels.skill).join(', ') }),
      ]
    : [];
  // [search id, term, value, opens the background's rules text]
  const facts: [string, string, string, boolean][] = [
    [searchId.fact('background'), t.background, labels.entry('background', build?.background), !!background],
    [searchId.fact('alignment'), t.alignment, build?.alignment ? dictionary.rules.alignments[build.alignment] : '', false],
    ...profileFacts(story, dictionary).map(([key, label, value]): [string, string, string, boolean] => [searchId.fact(key), label, value, false]),
  ];
  const known = facts.filter(([id, , value]) => value && visible(id));
  const fields = story ? STORY_FIELDS.filter((field) => story.fields[field].trim() && visible(searchId.story(field))) : [];

  return (
    <div className="space-y-6">
      {known.length > 0 && (
        <dl className="grid gap-2 sm:grid-cols-2">
          {known.map(([id, term, value, opens]) => (
            <div key={id} className={`realm-tile flex items-start gap-2 px-3 py-2${opens ? ' realm-cover' : ''}`}>
              <div className="min-w-0 flex-1">
                <dt className="text-2xs text-fg-muted">{term}</dt>
                <dd className="text-sm font-semibold text-fg">
                  {opens ? (
                    <button type="button" className="realm-cover__open" aria-haspopup="dialog" aria-label={formatMessage(dictionary.characters.info.details, { name: value })} onClick={() => setOpen(true)}>
                      <span className="font-semibold">{value}</span>
                    </button>
                  ) : (
                    value
                  )}
                  <SearchAlias id={id} />
                </dd>
              </div>
              {opens && <InfoMarker className="realm-info-dot--slide -mr-1" />}
            </div>
          ))}
        </dl>
      )}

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

      <DetailDrawer open={open && !!background} title={labels.entry('background', build?.background)} subtitle={t.background} onClose={close} closeLabel={dictionary.ui.close}>
        <div className="space-y-4">
          <ul className="space-y-1 text-sm text-fg-secondary">
            {backgroundFacts.map((fact) => (
              <li key={fact}>{fact}</li>
            ))}
          </ul>
          {backgroundText && <RulesText text={backgroundText} />}
        </div>
      </DetailDrawer>
    </div>
  );
}
