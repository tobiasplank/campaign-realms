/**
 * "Features" tab: class and subclass features, species traits and feats as
 * cards (the sheet's deep tiles) with where they come from and the start of
 * their text; a click on a card opens the rules text in the detail drawer.
 * Below, proficiencies and training (armor, weapons, weapon masteries,
 * tools, languages). The person of the character stands around it in the same
 * tab (PersonaFacts.tsx, PersonaStory.tsx).
 */
import { useCallback, useContext, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import RulesText from '../../base/RulesText';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import type { AiStage } from '../../../lib/campaignContent/aiMark';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/aiMark';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/sheetInfo';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet, DerivedFeature } from '../../../lib/rules/srd521/types';
import { featureDescription, featureName, type RulesLabels } from '../labels';
import { formatMessage } from '../../../lib/ui/format';
import { InfoMarker } from './InfoDot';
import SearchAlias from './SearchAlias';
import { searchId, SheetSearchContext, useSearchFilter } from './searchContext';
import { trainingRows } from './trainingRows';
import '../../../styles/play.css';
import '../../../styles/sheet.css';

interface FeaturesTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
}

interface Entry {
  key: string;
  name: string;
  description: string;
  /** Where it comes from (class and level, species, feat) */
  source?: string;
  gold?: boolean;
  /** Campaign content the assistant worked on: the tag shows with its text */
  ai?: AiStage;
}

/** The first words of a rules text, without its Markdown marks */
const teaser = (text: string) =>
  text
    .replace(/[*_#>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const heading = 'font-serif font-bold text-heading mb-2';

function EntryList({ title, entries, onDetails, detailsLabel }: { title: string; entries: Entry[]; onDetails: (entry: Entry) => void; detailsLabel: (name: string) => string }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h3 className={heading}>{title}</h3>
      <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {entries.map((entry) => (
          <li key={entry.key} className="realm-tile realm-cover realm-feature-card" data-gold={entry.gold || undefined}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                {entry.description ? (
                  // The whole card opens the rules text
                  <button type="button" className="realm-cover__open text-sm text-fg" aria-haspopup="dialog" aria-label={detailsLabel(entry.name)} onClick={() => onDetails(entry)}>
                    <span className={entry.gold ? 'font-semibold text-gold' : 'font-semibold'}>{entry.name}</span>
                  </button>
                ) : (
                  <p className={entry.gold ? 'text-sm font-semibold text-gold' : 'text-sm font-semibold text-fg'}>{entry.name}</p>
                )}
                <SearchAlias id={entry.key} />
                {entry.source && <p className="text-2xs text-fg-muted">{entry.source}</p>}
              </div>
              {entry.description && <InfoMarker className="realm-info-dot--slide -mr-1 -mt-0.5" />}
            </div>
            {entry.description && <p className="line-clamp-2 text-xs text-fg-secondary">{teaser(entry.description)}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function FeaturesTab({ sheet, content, labels, dictionary }: FeaturesTabProps) {
  const t = dictionary.characters.sheet;
  const [detail, setDetail] = useState<Entry | null>(null);
  const close = useCallback(() => setDetail(null), []);

  const visible = useSearchFilter();
  const { result } = useContext(SheetSearchContext);
  const sourceOf = (feature: DerivedFeature) => {
    const kind = feature.source === 'species' ? 'species' : feature.source === 'subclass' ? 'subclass' : feature.source === 'feat' ? 'feat' : 'class';
    const name = labels.entry(kind, feature.ref);
    return feature.source === 'class' || feature.source === 'subclass' ? formatMessage(t.featureSource, { source: name, level: feature.level }) : name;
  };
  const toEntry = (feature: DerivedFeature): Entry => ({
    key: searchId.feature(feature),
    name: featureName(feature, content, labels),
    description: featureDescription(feature, content, labels),
    source: sourceOf(feature),
  });
  const shown = (entry: Entry) => visible(entry.key);
  const classFeatures = sheet.features.filter((feature) => feature.source === 'class' || feature.source === 'subclass').map(toEntry).filter(shown);
  const speciesTraits = sheet.features.filter((feature) => feature.source === 'species').map(toEntry).filter(shown);
  // Feat benefits are part of the feat's own text
  const feats = sheet.feats
    .map((ref): Entry => {
      const feat = content.get('feat', ref);
      return { key: searchId.feat(ref), name: labels.entry('feat', ref), description: labels.text(feat?.description), source: t.featSource, gold: true, ...(feat?.ai ? { ai: feat.ai } : {}) };
    })
    .filter(shown);

  const detailsLabel = (name: string) => formatMessage(dictionary.sheetInfo.details, { name });
  const known = trainingRows(sheet, labels, dictionary).filter(([kind, , values]) => values.length > 0 && visible(searchId.training(kind)));
  const empty = classFeatures.length + speciesTraits.length + feats.length + known.length === 0;

  return (
    <div className="space-y-6">
      {empty && !result.active && <p className="text-xs text-fg-muted">{t.noFeatures}</p>}
      <EntryList title={t.classFeatures} entries={classFeatures} onDetails={setDetail} detailsLabel={detailsLabel} />
      <EntryList title={t.speciesTraits} entries={speciesTraits} onDetails={setDetail} detailsLabel={detailsLabel} />
      <EntryList title={t.feats} entries={feats} onDetails={setDetail} detailsLabel={detailsLabel} />
      {known.length > 0 && (
        <section>
          <h3 className={heading}>{t.training}</h3>
          <dl className="realm-tile space-y-1 p-3 text-xs">
            {known.map(([kind, label, values]) => (
              <div key={kind} className="flex flex-wrap gap-x-2">
                <dt className="text-fg-muted">{label}:</dt>
                <dd className="text-fg">{values.join(', ')}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <DetailDrawer open={detail !== null} title={detail?.name ?? ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && (
          <div className="space-y-3">
            <AiStageTag labels={dictionary.aiMark} marked={detail.ai} />
            <RulesText text={detail.description} />
          </div>
        )}
      </DetailDrawer>
    </div>
  );
}
