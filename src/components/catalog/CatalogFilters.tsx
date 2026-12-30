/**
 * The window that narrows the member's own content: kind, campaign, source,
 * language and collection (redesign, plan
 * 20261230_plan_redesign_foundation.md, stage 10).
 */
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import SegmentedControl from '../base/SegmentedControl';
import SelectField from '../base/SelectField';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/content';
import '../../i18n/parts/library';
import type { CatalogCollection, CatalogKind } from '../../lib/catalog/model';
import type { CatalogCampaign } from '../../lib/catalog/sync';
import { recordOf } from '../../lib/validate';
import { formatMessage } from '../../lib/ui/format';
import type { CatalogFilterValues } from './filters';

interface CatalogFiltersProps {
  dictionary: TranslationDictionary;
  values: CatalogFilterValues;
  onChange: (values: CatalogFilterValues) => void;
  /** Kinds that have entries in the chosen area */
  kinds: readonly CatalogKind[];
  campaigns: readonly CatalogCampaign[];
  languages: readonly string[];
  collections: readonly CatalogCollection[];
  /** Entries the filters leave */
  count: number;
  onReset: () => void;
  onClose: () => void;
}

export default function CatalogFilters({ dictionary, values, onChange, kinds, campaigns, languages, collections, count, onReset, onClose }: CatalogFiltersProps) {
  const t = dictionary.catalog;
  const shared = dictionary.contentManager;
  const languageNames = recordOf(dictionary.contentWizard.languages);
  const set = <K extends keyof CatalogFilterValues>(key: K, value: CatalogFilterValues[K]) => onChange({ ...values, [key]: value });
  return (
    <Dialog open size="sm" title={shared.filterTitle} description={t.heading} onClose={onClose} closeLabel={dictionary.ui.close}>
      <div className="space-y-5">
        {kinds.length > 1 && (
          <SelectField
            label={t.kindFilter}
            value={kinds.some((kind) => kind === values.kind) ? values.kind : 'all'}
            onChange={(value) => set('kind', kinds.find((kind) => kind === value) ?? 'all')}
            options={[{ value: 'all', label: t.allKinds }, ...kinds.map((kind) => ({ value: kind, label: kind === 'note' ? t.note : shared.kinds[kind] }))]}
          />
        )}
        <SelectField label={t.campaignFilter} value={values.campaign} onChange={(value) => set('campaign', value)} options={[{ value: 'all', label: t.allCampaigns }, ...campaigns.map((campaign) => ({ value: campaign.id, label: campaign.title }))]} />
        <div className="space-y-1.5">
          <p className="realm-field-label" aria-hidden="true">
            {t.sourceFilter}
          </p>
          <SegmentedControl<CatalogFilterValues['source']> label={t.sourceFilter} value={values.source} onChange={(value) => set('source', value)} options={(['all', 'srd', 'own'] as const).map((value) => ({ value, label: t.sources[value] }))} />
        </div>
        {languages.length > 1 && (
          <SelectField
            label={t.languageFilter}
            value={values.language}
            onChange={(value) => set('language', value)}
            options={[{ value: 'all', label: t.allLanguages }, ...languages.map((value) => ({ value, label: String(languageNames[value] ?? value) }))]}
          />
        )}
        {collections.length > 0 && (
          <SelectField label={t.collectionFilter} value={values.collection} onChange={(value) => set('collection', value)} options={[{ value: 'all', label: t.allCollections }, ...collections.map((collection) => ({ value: collection.id, label: collection.name }))]} />
        )}
        <div className="realm-surface px-4 py-3">
          <Checkbox checked={values.differsOnly} onChange={(value) => set('differsOnly', value)} label={t.differsOnly} />
        </div>
        <div className="flex flex-col items-center gap-1">
          <Button variant="primary" className="w-full max-w-80" onClick={onClose}>
            {count === 1 ? shared.showOne : formatMessage(shared.showCount, { count })}
          </Button>
          <Button onClick={onReset}>{shared.resetFilters}</Button>
        </div>
      </div>
    </Dialog>
  );
}
