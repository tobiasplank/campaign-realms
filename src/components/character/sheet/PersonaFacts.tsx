/**
 * The person in short, above the features in their tab (redesign, stage 6):
 * background and alignment as tiles (the background opens its rules text like
 * the cards of the other tabs) and the profile facts (physical
 * characteristics, lifestyle, faith).
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import RulesText from '../../base/RulesText';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import { formatMessage } from '../../../lib/ui/format';
import { InfoMarker } from './InfoDot';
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
import '../../../styles/play.css';

interface PersonaFactsProps {
  build: CharacterBuild | null;
  content: RulesContent;
  story: CharacterStorySection | null;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

export default function PersonaFacts({ build, content, story, labels, dictionary }: PersonaFactsProps) {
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
    <>
      <dl className="grid gap-2 sm:grid-cols-2">
        {known.map(([id, term, value, opens]) => (
          <div key={id} className={`realm-tile flex items-start gap-2 px-3 py-2${opens ? ' realm-cover' : ''}`}>
            <div className="min-w-0 flex-1">
              <dt className="text-2xs text-fg-muted">{term}</dt>
              <dd className="text-sm font-semibold text-fg">
                {opens ? (
                  <button type="button" className="realm-cover__open" aria-haspopup="dialog" aria-label={formatMessage(dictionary.sheetInfo.details, { name: value })} onClick={() => setOpen(true)}>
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
    </>
  );
}
