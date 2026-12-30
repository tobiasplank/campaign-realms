/**
 * "Features" tab (redesign, stage 6): what the character can do as rows, one
 * list for each class (with its subclass), the species and the feats, each
 * with its level and the start of its text; a row opens the rules text in the
 * detail drawer. Then proficiencies and training. The person of the character
 * stands around it in the same tab (PersonaFacts.tsx, PersonaStory.tsx).
 */
import { useCallback, useContext, useState, type ReactNode } from 'react';
import ArtPicture from '../../base/ArtPicture';
import EntityAvatar from '../../base/EntityAvatar';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import { AiStageTag } from '../../campaign/assistant/AiTag';
import type { AiStage } from '../../../lib/campaignContent/aiMark';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/aiMark';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/sheetInfo';
import { entryArt, type ArtId } from '../../../lib/art';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet, DerivedFeature } from '../../../lib/rules/srd521/types';
import { entryImage } from '../../../lib/srd/entryImage';
import type { SrdImage } from '../../../lib/srd/overrides';
import { useSrdPicture } from '../../../lib/srd/useSrdPicture';
import { featureDescription, featureName, type RulesLabels } from '../labels';
import { formatMessage } from '../../../lib/ui/format';
import SearchAlias from './SearchAlias';
import { searchId, SheetSearchContext, useSearchFilter } from './searchContext';
import { trainingRows } from './trainingRows';
import '../../../styles/sheet.css';

interface FeaturesTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** The person in short, before the class */
  facts?: ReactNode;
  /** The longer texts of the person, at the end */
  story?: ReactNode;
}

interface Entry {
  key: string;
  name: string;
  description: string;
  /** Beside the name: the level, with the subclass it comes from */
  note?: string;
  /** Campaign content the assistant worked on: the tag shows with its text */
  ai?: AiStage;
  /** Feats have pictures of their own; null for one without */
  image?: SrdImage | null;
}

/** The first words of a rules text, without its Markdown marks */
const teaser = (text: string) =>
  text
    .replace(/[*_#>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const FeatPicture = ({ image }: { image: SrdImage | null }) => <EntityAvatar src={useSrdPicture('option', image?.path)} crop={image?.crops?.avatar} size="md" shape="square" fallback="star" className="realm-picture-rows__picture" />;

/** The painted class or species before the heading of its list; its features have no pictures of their own */
function EntryList({ title, art, entries, onDetails, detailsLabel }: { title: string; art?: ArtId | null; entries: Entry[]; onDetails: (entry: Entry) => void; detailsLabel: (name: string) => string }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h3 className={`realm-sheet-title ${art ? 'realm-sheet-title--art' : ''}`}>
        {art && <ArtPicture id={art} icon="book-open" />}
        {title}
      </h3>
      <ul className="realm-surface realm-list-rule px-4 py-1">
        {entries.map((entry) => {
          const inner = (
            <>
              {entry.image !== undefined && <FeatPicture image={entry.image} />}
              <span className="min-w-0 flex-1">
                <span className="font-serif text-lg leading-tight font-semibold text-heading">{entry.name}</span>
                {entry.note && <span className="text-2xs text-fg-muted"> {entry.note}</span>}
                <SearchAlias id={entry.key} />
                {entry.description && <span className="line-clamp-2 text-xs leading-snug text-fg-secondary">{teaser(entry.description)}</span>}
              </span>
            </>
          );
          return (
            <li key={entry.key} data-entry={entry.key}>
              {entry.description ? (
                <button type="button" className="realm-sheet-hand realm-sheet-hand--text" aria-haspopup="dialog" aria-label={detailsLabel(entry.name)} onClick={() => onDetails(entry)}>
                  {inner}
                  <Icon name="chevron-right" className="shrink-0 text-fg-muted" />
                </button>
              ) : (
                <div className="realm-sheet-hand realm-sheet-hand--text">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function FeaturesTab({ sheet, content, labels, dictionary, facts, story }: FeaturesTabProps) {
  const t = dictionary.characters.sheet;
  const [detail, setDetail] = useState<Entry | null>(null);
  const close = useCallback(() => setDetail(null), []);

  const visible = useSearchFilter();
  const { result } = useContext(SheetSearchContext);
  const levelOf = (feature: DerivedFeature) => {
    if (feature.source === 'class') return formatMessage(t.featureLevel, { level: feature.level });
    if (feature.source === 'subclass') return formatMessage(t.featureSource, { source: labels.entry('subclass', feature.ref), level: feature.level });
    return undefined;
  };
  const toEntry = (feature: DerivedFeature): Entry => ({
    key: searchId.feature(feature),
    name: featureName(feature, content, labels),
    description: featureDescription(feature, content, labels),
    note: levelOf(feature),
  });
  const shown = (entry: Entry) => visible(entry.key);
  const classes = sheet.classes.map((own) => ({
    ref: own.ref,
    entries: sheet.features.filter((feature) => (feature.source === 'class' && feature.ref === own.ref) || (feature.source === 'subclass' && feature.ref === own.subclass)).map(toEntry).filter(shown),
  }));
  const species = sheet.features.filter((feature) => feature.source === 'species');
  const speciesTraits = species.map(toEntry).filter(shown);
  // Feat benefits are part of the feat's own text
  const feats = sheet.feats
    .map((ref): Entry => {
      const feat = content.get('feat', ref);
      return { key: searchId.feat(ref), name: labels.entry('feat', ref), description: labels.text(feat?.description), image: entryImage(feat), ...(feat?.ai ? { ai: feat.ai } : {}) };
    })
    .filter(shown);

  const detailsLabel = (name: string) => formatMessage(dictionary.sheetInfo.details, { name });
  const known = trainingRows(sheet, labels, dictionary).filter(([kind, , values]) => values.length > 0 && visible(searchId.training(kind)));
  const empty = classes.every(({ entries }) => entries.length === 0) && speciesTraits.length + feats.length + known.length === 0;

  return (
    <>
      <div className="realm-sheet-columns">
        <div className="realm-sheet-column empty:hidden">
          {facts}
          {empty && !result.active && <p className="text-xs text-fg-muted">{t.noFeatures}</p>}
          {classes.map(({ ref, entries }) => (
            <EntryList key={ref} title={labels.entry('class', ref) || t.classFeatures} art={entryArt('class', ref)} entries={entries} onDetails={setDetail} detailsLabel={detailsLabel} />
          ))}
          <EntryList title={labels.entry('species', species[0]?.ref) || t.speciesTraits} art={species[0] ? entryArt('species', species[0].ref) : null} entries={speciesTraits} onDetails={setDetail} detailsLabel={detailsLabel} />
        </div>
        <div className="realm-sheet-column">
          <EntryList title={t.feats} entries={feats} onDetails={setDetail} detailsLabel={detailsLabel} />
          {known.length > 0 && (
            <section>
              <h3 className="realm-sheet-title">{t.training}</h3>
              <dl className="realm-sheet-terms">
                {known.map(([kind, label, values]) => (
                  <div key={kind}>
                    <dt>{label}</dt>
                    <dd>{values.join(', ')}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {story}
        </div>
      </div>
      <DetailDrawer open={detail !== null} title={detail?.name ?? ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && (
          <div className="space-y-3">
            <AiStageTag labels={dictionary.aiMark} marked={detail.ai} />
            <RulesText text={detail.description} />
          </div>
        )}
      </DetailDrawer>
    </>
  );
}
