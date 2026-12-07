/**
 * "Features" tab: class and subclass features, species traits and feats,
 * each with its rules text in the detail drawer, followed by proficiencies
 * and training (armor, weapons, weapon masteries, tools, languages).
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet, DerivedFeature } from '../../../lib/rules/srd521/types';
import { featureDescription, featureName } from '../CharacterSheetView';
import type { RulesLabels } from '../labels';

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
  gold?: boolean;
}

const heading = 'font-serif font-bold text-heading mb-2';

function EntryList({ title, entries, onDetails, detailsLabel }: { title: string; entries: Entry[]; onDetails: (entry: Entry) => void; detailsLabel: string }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h3 className={heading}>{title}</h3>
      <ul className="divide-y divide-line-subtle text-xs">
        {entries.map((entry) => (
          <li key={entry.key} className="flex items-center justify-between gap-2 py-1.5">
            <span className={entry.gold ? 'text-gold font-semibold' : 'text-fg font-semibold'}>{entry.name}</span>
            {entry.description && (
              <button type="button" className="realm-details-link" aria-haspopup="dialog" onClick={() => onDetails(entry)}>
                <Icon name="info" />
                {detailsLabel}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function FeaturesTab({ sheet, content, labels, dictionary }: FeaturesTabProps) {
  const t = dictionary.characters.sheet;
  const view = dictionary.characters.view;
  const rules = dictionary.rules;
  const [detail, setDetail] = useState<Entry | null>(null);
  const close = useCallback(() => setDetail(null), []);

  const toEntry = (feature: DerivedFeature): Entry => ({
    key: `${feature.source}:${feature.ref}:${feature.key}`,
    name: featureName(feature, content, labels),
    description: featureDescription(feature, content, labels),
  });
  const classFeatures = sheet.features.filter((feature) => feature.source === 'class' || feature.source === 'subclass').map(toEntry);
  const speciesTraits = sheet.features.filter((feature) => feature.source === 'species').map(toEntry);
  // Feat benefits are part of the feat's own text
  const feats = sheet.feats.map((ref): Entry => ({ key: ref, name: labels.entry('feat', ref), description: labels.text(content.get('feat', ref)?.description), gold: true }));

  const proficiencies: [string, string[]][] = [
    [view.armor, sheet.proficiencies.armor.map((value) => rules.armorTraining[value as keyof typeof rules.armorTraining] ?? value)],
    [view.weapons, sheet.proficiencies.weaponCategories.map((value) => rules.weaponCategories[value as keyof typeof rules.weaponCategories] ?? value)],
    [t.weaponMasteries, sheet.weaponMasteries.map((ref) => labels.entry('item', ref))],
    [view.tools, sheet.proficiencies.tools.map((ref) => labels.entry('item', ref))],
    [view.languages, sheet.proficiencies.languages.map((ref) => labels.entry('language', ref))],
  ];
  const known = proficiencies.filter(([, values]) => values.length > 0);
  const empty = classFeatures.length + speciesTraits.length + feats.length === 0;

  return (
    <div className="space-y-6">
      {empty && <p className="text-xs text-fg-muted">{t.noFeatures}</p>}
      <EntryList title={t.classFeatures} entries={classFeatures} onDetails={setDetail} detailsLabel={dictionary.ui.details} />
      <EntryList title={t.speciesTraits} entries={speciesTraits} onDetails={setDetail} detailsLabel={dictionary.ui.details} />
      <EntryList title={t.feats} entries={feats} onDetails={setDetail} detailsLabel={dictionary.ui.details} />
      {known.length > 0 && (
        <section>
          <h3 className={heading}>{t.training}</h3>
          <dl className="space-y-1 text-xs">
            {known.map(([label, values]) => (
              <div key={label} className="flex flex-wrap gap-x-2">
                <dt className="text-fg-muted">{label}:</dt>
                <dd className="text-fg">{values.join(', ')}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <DetailDrawer open={detail !== null} title={detail?.name ?? ''} onClose={close} closeLabel={dictionary.ui.close}>
        {detail && <RulesText text={detail.description} />}
      </DetailDrawer>
    </div>
  );
}
