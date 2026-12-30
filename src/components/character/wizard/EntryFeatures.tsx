/** What a class, subclass or species brings, in a drawer: its text and its features with their levels (StepContent.tsx) */
import DetailDrawer from '../../base/DetailDrawer';
import RulesText from '../../base/RulesText';
import { EntryNotice } from '../../content/SrdNotice';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import type { Feature } from '../../../lib/srd/schema';
import type { ContentEntry } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesLabels } from '../labels';

interface EntryFeaturesProps {
  entry: ContentEntry<'class'> | ContentEntry<'subclass'> | ContentEntry<'species'>;
  features: readonly Feature[];
  /** Traits of a species have no level of their own */
  levels?: boolean;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  onClose: () => void;
}

export default function EntryFeatures({ entry, features, levels = true, labels, dictionary, onClose }: EntryFeaturesProps) {
  const text = labels.text(entry.description);
  return (
    <DetailDrawer open title={labels.text(entry.name)} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-4">
        {text && <RulesText text={text} />}
        {features.map((feature) => (
          <section key={feature.key} className="space-y-1">
            <h3 className="font-serif text-lg leading-tight font-semibold text-heading">
              {labels.text(feature.name)}
              {levels && <span className="ml-2 font-sans text-xs font-normal text-fg-secondary">{formatMessage(dictionary.characterWizard.preview.level, { level: feature.level })}</span>}
            </h3>
            <RulesText text={labels.text(feature.description)} />
          </section>
        ))}
        <EntryNotice dictionary={dictionary} entry={entry} />
      </div>
    </DetailDrawer>
  );
}
