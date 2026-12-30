/**
 * The person in short, at the head of the features tab (redesign, stage 6):
 * background, alignment and the profile facts (physical characteristics,
 * lifestyle, faith) as rows; the background opens what it gives by the rules.
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { formatMessage } from '../../../lib/ui/format';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/sheetInfo';
import type { CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { profileFacts } from './profileFacts';
import { searchId, useSearchFilter } from './searchContext';
import '../../../styles/sheet.css';

interface PersonaFactsProps {
  build: CharacterBuild | null;
  content: RulesContent;
  story: CharacterStorySection | null;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  name?: string;
  /** Where the owner changes them */
  editHref?: string;
}

export default function PersonaFacts({ build, content, story, labels, dictionary, name, editHref }: PersonaFactsProps) {
  const t = dictionary.characters.sheet;
  const visible = useSearchFilter();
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
  if (known.length === 0) return null;

  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="realm-sheet-title">{name ? formatMessage(t.about, { name }) : dictionary.characterWizard.detailsStep.profileTitle}</h3>
        {editHref && (
          <a className="realm-btn realm-btn--ghost realm-btn--sm -my-2" href={editHref}>
            <Icon name="pencil" />
            {t.editProfile}
          </a>
        )}
      </div>
      <ul className="realm-surface realm-list-rule px-4 py-1">
        {known.map(([id, term, value, opens]) => {
          const inner = (
            <>
              <span className="shrink-0 text-xs text-fg-secondary">{term}</span>
              <span className="min-w-0 flex-1 break-words text-right font-semibold">
                {value}
                <SearchAlias id={id} />
              </span>
            </>
          );
          return (
            <li key={id}>
              {opens ? (
                <button type="button" className="realm-sheet-line" aria-haspopup="dialog" onClick={() => setOpen(true)}>
                  {inner}
                  <Icon name="chevron-right" className="text-fg-muted" />
                </button>
              ) : (
                <div className="realm-sheet-line">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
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
    </section>
  );
}
